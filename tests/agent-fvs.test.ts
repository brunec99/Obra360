import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fvsLocalPath,
  fvsNcStatusLabel,
  matchFvsWork,
  type FvsLocal,
  type FvsNc,
  type FvsRead,
  type FvsSheet,
  type FvsWork,
} from '../src/domain/fvs';
import { FVS_TOOL_SPEC, fvsReport, parseFvsInput } from '../src/application/use-cases/agent-fvs-report';
import {
  createFvsReader,
  FVS_CONSULTA_URL,
  fvsTokenFromEnv,
  resetFvsWorksCache,
  type FvsFetch,
} from '../src/infrastructure/integrations/fvs/client';

/** FVS (01/12/2026): ligação entre as obras, caminho do local, relatório da Claudia e leitura com a chave, com um
 * `fetch` falso. Os formatos são os da resposta real da consulta do Thiago em 01/12/2026. */

const TODAY = '2026-12-01';
const work = (over: Partial<FvsWork>): FvsWork => ({
  id: 'x',
  nome: 'X',
  sigla: null,
  sienge_building_id: null,
  fase: 'em_obra',
  ativo: true,
  ...over,
});
const WORKS: FvsWork[] = [
  work({ id: 'f-blt', nome: 'Blentt', sigla: 'BLT' }),
  work({ id: 'f-moz', nome: 'Mozine', sigla: 'MOZ' }),
  work({ id: 'f-bio-old', nome: 'Bioma', ativo: false }),
  work({ id: 'f-bio', nome: 'Bioma', ativo: true }),
  work({ id: 'f-sienge', nome: 'Outro nome', sigla: 'ZZZ', sienge_building_id: 99 }),
];

test('matchFvsWork: empreendimento do Sienge, depois sigla, depois nome sem acento; com duas, a ativa', () => {
  assert.equal(matchFvsWork({ name: 'Blentt', code: 'BLT' }, WORKS)?.id, 'f-blt');
  // Mozine é MZN no Obra 360 e MOZ na FVS: casa pelo nome.
  assert.equal(matchFvsWork({ name: 'MOZINE', code: 'MZN' }, WORKS)?.id, 'f-moz');
  assert.equal(matchFvsWork({ name: 'Bioma', code: 'BIO' }, WORKS)?.id, 'f-bio');
  assert.equal(matchFvsWork({ name: 'Qualquer', code: 'QQQ', siengeBuildingId: 99 }, WORKS)?.id, 'f-sienge');
  assert.equal(matchFvsWork({ name: 'Nova Sede', code: 'NVS', siengeBuildingId: 58 }, WORKS), undefined);
});

const LOCAIS: FvsLocal[] = [
  { id: 'root', parent_id: null, nivel: 'Torre', nome: 'ÚNICA', ordem: 0, ativo: true },
  { id: 'p2', parent_id: 'root', nivel: 'Pavimento', nome: 'PAV 02', ordem: 2, ativo: true },
  { id: 'a201', parent_id: 'p2', nivel: 'Apartamento', nome: 'AP 201 ', ordem: 0, ativo: true },
];

test('fvsLocalPath: caminho na árvore sem a raiz única; com duas raízes, a raiz fica', () => {
  const path = fvsLocalPath(LOCAIS);
  assert.equal(path('a201'), 'PAV 02 › AP 201');
  assert.equal(path('root'), 'ÚNICA');
  assert.equal(path('nao-existe'), '');
  assert.equal(path(null), '');
  const two = fvsLocalPath([...LOCAIS, { id: 'r2', parent_id: null, nivel: 'Torre', nome: 'TORRE B', ordem: 1, ativo: true }]);
  assert.equal(two('a201'), 'ÚNICA › PAV 02 › AP 201');
});

test('fvsNcStatusLabel: corrigida = resolvida, fechada = concessão', () => {
  assert.equal(fvsNcStatusLabel({ status: 'corrigida', tipo_encerramento: 'resolucao' }), 'resolvida');
  assert.equal(fvsNcStatusLabel({ status: 'fechada', tipo_encerramento: 'concessao' }), 'encerrada por concessão (risco assumido)');
  assert.equal(fvsNcStatusLabel({ status: 'aberta', tipo_encerramento: null }), 'aberta');
});

test('parseFvsInput: foco, situação do foco, período nos dois campos, evolução em meses e limite', () => {
  assert.deepEqual(parseFvsInput({}, TODAY), { ok: true, value: { limite: 40, request: { foco: 'resumo' } } });
  assert.deepEqual(parseFvsInput({ foco: 'evolucao' }, TODAY), {
    ok: true,
    value: { limite: 40, request: { foco: 'evolucao', de: '2026-10', ate: '2026-12' } },
  });
  assert.deepEqual(parseFvsInput({ foco: 'evolucao', de: '2026-01-15', ate: '2026-03-02' }, TODAY), {
    ok: true,
    value: { limite: 40, request: { foco: 'evolucao', de: '2026-01', ate: '2026-03' } },
  });
  assert.deepEqual(parseFvsInput({ foco: 'liberacoes', de: '2026-11-01', ate: '2026-11-30', limite: 500 }, TODAY), {
    ok: true,
    value: { limite: 150, request: { foco: 'liberacoes' }, releasePeriod: { de: '2026-11-01', ate: '2026-11-30' } },
  });
  const errors = [
    parseFvsInput({ foco: 'tudo' }, TODAY),
    parseFvsInput({ foco: 'ncs', situacao: 'pendentes' }, TODAY),
    parseFvsInput({ foco: 'resumo', situacao: 'abertas' }, TODAY),
    parseFvsInput({ de: '2026-11-01' }, TODAY),
    parseFvsInput({ de: '01/11/2026', ate: '30/11/2026' }, TODAY),
    parseFvsInput({ de: '2026-11-30', ate: '2026-11-01' }, TODAY),
    parseFvsInput({ de: '2025-01-01', ate: '2026-11-30' }, TODAY),
    parseFvsInput({ foco: 'evolucao', de: '2024-01-01', ate: '2026-11-30' }, TODAY),
  ];
  for (const result of errors) assert.equal(result.ok, false, JSON.stringify(result));
  assert.equal(FVS_TOOL_SPEC.input_schema.additionalProperties, false);
});

// ─── Relatório ──────────────────────────────────────────────────────────────────

const sheet = (over: Partial<FvsSheet>): FvsSheet => ({
  ficha_id: 's1',
  ficha_modelo_id: 'm1',
  ficha_codigo: 'SGQ-FVS-018.02',
  ficha_nome: '02 - Revestimento Cerâmico - Piso',
  local_id: 'a201',
  empreiteiro_id: 'e1',
  empreiteiro_nome: 'LIGA REVESTIMENTOS LTDA',
  status: 'em_preenchimento',
  situacao: 'vencida',
  data_ref: '2026-11-10T12:00:00+00:00',
  data_liberacao: '2026-11-16',
  vencimento: '2026-11-21',
  assinado_em: null,
  ...over,
});
const nc = (over: Partial<FvsNc>): FvsNc => ({
  id: 'n1',
  numero: 3,
  ficha_id: 's1',
  local_id: 'a201',
  status: 'aberta',
  severidade: 'grave',
  descricao: 'Ausência de ralo linear',
  origem: 'envio',
  data_abertura: '2026-10-21T22:49:37+00:00',
  data_prazo: '2026-11-20',
  data_encerramento: null,
  tipo_encerramento: null,
  empreiteiro_resolucao_id: 'e1',
  ...over,
});
const ok = (over: Partial<Extract<FvsRead, { status: 'ok' }>>): FvsRead => ({
  status: 'ok',
  work: WORKS[0],
  request: { foco: 'resumo' },
  readAt: '2026-12-01T10:31:00.000Z',
  ...over,
});
const entry = (data: FvsRead, workName = 'Blentt') => ({ workId: 'w1', workName, data });

test('fvsReport: resumo com o painel, os empreiteiros pelo nome e a auditoria PQT', () => {
  const text = fvsReport(
    [
      entry(
        ok({
          painel: {
            dia_inicio: null,
            dia_fim: TODAY,
            fvs_abertas: 395,
            fvs_fechadas: 227,
            ncs_abertas: 217,
            ncs_resolvidas: 64,
            prazo_num: 40,
            prazo_den: 213,
            prazo_abertas: 149,
            ra_num: 4,
            ra_den: 68,
            prazo_medio_soma_dias: 1436,
            prazo_medio_den: 64,
            ncs_em_aberto: 149,
            ncs_em_aberto_graves: 12,
            ncs_vencidas: 48,
            ncs_vencem_7: 2,
            ncs_no_prazo: 99,
            ncs_sem_prazo: 0,
            nc_primeira_a_vencer: '2026-11-20',
            ncs_em_aberto_por_responsavel: { e1: 56, desconhecido1234: 3 },
            fvs_em_andamento: 168,
            fvs_em_andamento_vencidas: 37,
            fvs_em_andamento_vencem: 0,
            fvs_em_andamento_no_prazo: 0,
            fvs_em_andamento_sem_liberacao: 131,
            fvs_aguardando: 0,
            fvs_aguardando_vencidas: 0,
            fvs_aguardando_vencem: 0,
            fvs_aguardando_no_prazo: 0,
            fvs_aguardando_sem_liberacao: 0,
            servicos_quebra_iminente: 0,
          },
          fichas: [sheet({})],
          pqt: [
            {
              id: 'q1',
              mes_referencia: '2026-11',
              status: 'em_andamento',
              versao: 0,
              nota_pqt: null,
              classificacao: null,
              indicadores: [],
              data_auditoria: '2026-11-06',
              auditor_nome: 'Auditor',
              finalizada_em: null,
            },
          ],
        }),
      ),
    ],
    {},
    TODAY,
  );
  assert.ok(text.startsWith('FVS · resumo · obra na FVS: Blentt (BLT, em obra) · lido às 07:31 de 01/12/2026'), text);
  assert.ok(text.includes('Fichas: 395 abertas (iniciadas até hoje), 227 fechadas (assinadas).'));
  assert.ok(text.includes('- Prazo médio para resolver: 22,4 dias (64 NCs resolvidas).'));
  assert.ok(text.includes('- Risco assumido (concessões ÷ NCs encerradas): 4 de 68 (5,9%).'));
  assert.ok(text.includes('NCs em aberto por empreiteiro: LIGA REVESTIMENTOS LTDA 56; empreiteiro sem nome (desconhe) 3.'));
  assert.ok(text.includes('Auditoria PQT: 11/2026: em andamento, versão 0, auditor Auditor, auditoria de 06/11/2026, sem nota.'));
  assert.ok(text.includes('- Nenhuma auditoria PQT desta obra foi encerrada ainda.'));
});

test('fvsReport: NCs abertas com local, serviço e empreiteiro; filtro e busca', () => {
  const data = ok({
    request: { foco: 'ncs' },
    locais: LOCAIS,
    fichas: [sheet({})],
    ncs: [
      nc({}),
      nc({ id: 'n2', numero: null, ficha_id: null, severidade: 'leve', descricao: 'Falta limpeza', data_prazo: '2026-12-10' }),
      nc({ id: 'n3', status: 'corrigida', tipo_encerramento: 'resolucao', data_encerramento: '2026-11-25T12:00:00+00:00' }),
      nc({ id: 'n4', status: 'cancelada' }),
    ],
  });
  const text = fvsReport([entry(data)], { foco: 'ncs' }, TODAY);
  assert.ok(
    text.includes('NCs registradas até hoje: 4 — 2 abertas (1 graves, 1 vencidas), 1 resolvidas, 0 por concessão, 1 canceladas.'),
    text,
  );
  assert.ok(text.includes('Na seleção: 2 NCs.'));
  assert.ok(
    text.includes(
      '- NC nº 3 | grave | PAV 02 › AP 201 | SGQ-FVS-018.02 02 - Revestimento Cerâmico - Piso | LIGA REVESTIMENTOS LTDA | Ausência de ralo linear | aberta em 21/10/2026, prazo 20/11/2026 (vencida há 11 dias) | aberta | no envio da ficha',
    ),
    text,
  );
  assert.ok(text.includes('- NC sem nº | leve | PAV 02 › AP 201 | sem ficha ligada | LIGA REVESTIMENTOS LTDA | Falta limpeza'));
  // A vencida vem antes da que ainda está no prazo.
  assert.ok(text.indexOf('NC nº 3') < text.indexOf('NC sem nº'));
  const closed = fvsReport([entry(data)], { foco: 'ncs', situacao: 'encerradas' }, TODAY);
  assert.ok(closed.includes('| resolvida em 25/11/2026 |'));
  const search = fvsReport([entry(data)], { foco: 'ncs', busca: 'limpeza' }, TODAY);
  assert.ok(search.includes('Na seleção (busca "limpeza"): 1 NC.'));
});

test('fvsReport: NCs com os campos do manual — em correção conta como aberta, tipo, quem corrige e as escondidas', () => {
  const data = ok({
    request: { foco: 'ncs' },
    locais: LOCAIS,
    fichas: [sheet({})],
    ncs: [
      nc({ empreiteiro_id: 'h-hidro', empreiteiro_nome: 'HIDROTEC LTDA', tipo_fvs: 'a', servico: 'Instalações' }),
      nc({ id: 'n2', numero: 4, status: 'em_correcao', empreiteiro_id: null, responsavel_tipo: 'interno', tipo_fvs: 'b' }),
      nc({ id: 'n3', numero: 5, status: 'verificada', tipo_encerramento: 'resolucao', empreiteiro_id: null }),
      nc({ id: 'n4', numero: 6, empreiteiro_id: 'h-hidro', empreiteiro_nome: 'HIDROTEC LTDA', nas_leituras_da_fvs: false }),
    ],
  });
  const text = fvsReport([entry(data)], { foco: 'ncs' }, TODAY);
  assert.ok(
    text.includes(
      'NCs registradas até hoje: 3 — 2 abertas (1 delas em correção, 2 graves, 2 vencidas), 1 resolvidas, 0 por concessão, 0 canceladas.',
    ),
    text,
  );
  assert.ok(text.includes('| Instalações | HIDROTEC LTDA |'), text);
  assert.ok(text.includes('| sem empreiteiro (responsável: ATR) |'), text);
  assert.ok(text.includes('| em correção |'), text);
  assert.ok(text.includes('Por tipo: apontamento da Terminalização 1; NC de ficha 1.'), text);
  assert.ok(!text.includes('NC nº 6'), 'a NC escondida na FVS não aparece');
});

test('fvsReport: fichas vencidas, assinatura no dia de São Paulo e limite com aviso', () => {
  const data = ok({
    request: { foco: 'fichas' },
    locais: LOCAIS,
    fichas: [
      sheet({}),
      sheet({ ficha_id: 's2', vencimento: '2026-11-25' }),
      // 01:30 UTC de 01/12 ainda é 30/11 em São Paulo.
      sheet({ ficha_id: 's3', status: 'assinada', situacao: 'assinada_no_prazo', assinado_em: '2026-12-01T01:30:00+00:00' }),
    ],
  });
  const text = fvsReport([entry(data)], { foco: 'fichas', situacao: 'vencidas', limite: 1 }, TODAY);
  assert.ok(text.includes('Fichas abertas até hoje: 3 — 2 em preenchimento, 0 aguardando assinatura, 1 assinadas.'), text);
  assert.ok(text.includes('liberação 16/11/2026, vencimento 21/11/2026 (vencida há 10 dias) | não assinada'));
  assert.ok(text.includes('(mostrando 1 de 2; filtre por situação ou busca)'));
  const signed = fvsReport([entry(data)], { foco: 'fichas', situacao: 'assinadas' }, TODAY);
  assert.ok(signed.includes('assinada em 30/11/2026'), signed);
});

test('fvsReport: liberações pendentes e recorte pela data de liberação', () => {
  const release = (over: object) => ({
    local_id: 'a201',
    local_nome: 'AP 201',
    ficha_modelo_id: 'm1',
    codigo: 'SGQ-FVS-025.03',
    servico: '03 - Textura Projetada',
    data_liberacao: '2026-11-16',
    fonte: 'manual',
    data_assinatura: null,
    dias_para_fvs: 15,
    situacao: 'atrasada',
    meta_dias: 5,
    vencimento: '2026-11-21',
    ...over,
  });
  const data = ok({
    request: { foco: 'liberacoes' },
    locais: LOCAIS,
    liberacoes: [
      release({}),
      release({ situacao: 'concluida_em_dia', data_liberacao: '2026-10-19', data_assinatura: '2026-10-22', dias_para_fvs: 3 }),
      release({ situacao: 'sem_liberacao', data_liberacao: null, fonte: null, dias_para_fvs: null, vencimento: null }),
    ],
  });
  const text = fvsReport([entry(data)], { foco: 'liberacoes' }, TODAY);
  assert.ok(text.includes('Pares local × serviço: 3 — 2 com data de liberação (2 digitadas na FVS), 1 sem data.'), text);
  assert.ok(
    text.includes(
      '- PAV 02 › AP 201 | SGQ-FVS-025.03 03 - Textura Projetada | liberado em 16/11/2026 (digitada na FVS) | vence 21/11/2026 (meta 5 dias) | sem ficha assinada há 15 dias | atrasada',
    ),
    text,
  );
  const october = fvsReport([entry(data)], { foco: 'liberacoes', situacao: 'todas', de: '2026-10-01', ate: '2026-10-31' }, TODAY);
  assert.ok(october.includes('Pares local × serviço: 1 —'), october);
  assert.ok(october.includes('assinada em 22/10/2026, 3 dias depois'));
});

test('fvsReport: motivos sem dado e "todas" com uma linha por obra', () => {
  assert.equal(
    fvsReport([entry({ status: 'unconfigured' })], {}, TODAY),
    'A consulta da FVS ainda não está configurada no servidor do Obra 360 (falta a chave de acesso). Avise o administrador do servidor.',
  );
  assert.equal(
    fvsReport([entry({ status: 'error', message: 'erro interno da FVS [código abc]' })], {}, TODAY),
    'Sem leitura da FVS: a FVS não respondeu: erro interno da FVS [código abc]',
  );
  // A chave falta para todas: uma frase só.
  assert.ok(
    fvsReport([entry({ status: 'unconfigured' }), entry({ status: 'unconfigured' }, 'Mozine')], {}, TODAY).startsWith(
      'A consulta da FVS ainda',
    ),
  );
  const all = fvsReport(
    [entry(ok({ request: { foco: 'resumo', light: true }, pqt: [] })), entry({ status: 'unmatched' }, 'Nova Sede')],
    {},
    TODAY,
  );
  assert.ok(all.startsWith('FVS · resumo de cada obra · lido às 07:31 de 01/12/2026'), all);
  assert.ok(all.includes('- Blentt (na FVS: Blentt): sem painel.'));
  assert.ok(all.includes('- Nova Sede: esta obra não tem obra correspondente na FVS'));
});

// ─── Leitura com a chave ────────────────────────────────────────────────────────

function fakeFetch(handler: (body: Record<string, unknown>) => { status?: number; json: unknown }) {
  const calls: { url: string; body: Record<string, unknown>; auth: string | null }[] = [];
  const fetcher: FvsFetch = async (url, init) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    calls.push({ url, body, auth: new Headers(init.headers).get('Authorization') });
    const { status = 200, json } = handler(body);
    return new Response(JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json' } });
  };
  return { fetcher, calls };
}
const rows = (consulta: string, linhas: unknown[]) => ({ json: { consulta, gerado_em: '2026-12-01T10:31:00.000Z', linhas } });

test('createFvsReader: sem chave não chama a FVS; liga a obra, lê o que o foco pede e não repete a mesma consulta', async () => {
  resetFvsWorksCache();
  assert.equal(fvsTokenFromEnv({ FVS_OBRA360_TOKEN: '  ' }), null);
  const none = fakeFetch(() => rows('obras', []));
  assert.deepEqual(await createFvsReader({ token: null, fetcher: none.fetcher })({ name: 'Blentt', code: 'BLT' }, { foco: 'resumo' }), {
    status: 'unconfigured',
  });
  assert.equal(none.calls.length, 0);

  const { fetcher, calls } = fakeFetch(body => {
    if (body.consulta === 'obras') return rows('obras', WORKS);
    if (body.consulta === 'painel') return rows('painel', [{ fvs_abertas: 1 }]);
    return rows(String(body.consulta), []);
  });
  const read = createFvsReader({ token: 'chave-de-teste', fetcher });
  const summary = await read({ name: 'Blentt', code: 'BLT' }, { foco: 'resumo' });
  assert.equal(summary.status, 'ok');
  assert.equal(calls[0].url, FVS_CONSULTA_URL);
  assert.ok(calls.every(c => c.auth === 'Bearer chave-de-teste'));
  assert.deepEqual(
    calls.map(c => c.body).sort((a, b) => String(a.consulta).localeCompare(String(b.consulta))),
    [
      { consulta: 'fichas', obra_id: 'f-blt', recorte: 'fvs_abertas' },
      { consulta: 'obras' },
      { consulta: 'painel', obra_id: 'f-blt' },
      { consulta: 'pqt', obra_id: 'f-blt' },
    ],
  );
  // NCs na mesma pergunta: as fichas já lidas não são lidas de novo, e a lista de obras fica na memória.
  calls.length = 0;
  await read({ name: 'Blentt', code: 'BLT' }, { foco: 'ncs', de: '2026-11-01', ate: '2026-11-30' });
  assert.deepEqual(calls.map(c => c.body.consulta).sort(), ['locais', 'ncs']);
  assert.deepEqual(calls.find(c => c.body.consulta === 'ncs')?.body, {
    consulta: 'ncs',
    obra_id: 'f-blt',
    de: '2026-11-01',
    ate: '2026-11-30',
  });
  // "Todas": sem fichas.
  calls.length = 0;
  await createFvsReader({ token: 'chave-de-teste', fetcher })({ name: 'Mozine', code: 'MZN' }, { foco: 'resumo', light: true });
  assert.deepEqual(calls.map(c => c.body.consulta).sort(), ['painel', 'pqt']);
  assert.deepEqual(await read({ name: 'Nova Sede', code: 'NVS' }, { foco: 'resumo' }), { status: 'unmatched' });
});

test('createFvsReader: erro da FVS vira motivo em português, com o código de rastreio', async () => {
  resetFvsWorksCache();
  const { fetcher } = fakeFetch(body =>
    body.consulta === 'obras' ? rows('obras', WORKS) : { status: 500, json: { error: 'erro_interno', correlation_id: 'abc-123' } },
  );
  assert.deepEqual(await createFvsReader({ token: 't', fetcher })({ name: 'Blentt', code: 'BLT' }, { foco: 'pqt' }), {
    status: 'error',
    message: 'erro interno da FVS [código abc-123]',
  });
  resetFvsWorksCache();
  const denied = fakeFetch(() => ({ status: 401, json: { error: 'nao_autorizado' } }));
  const result = await createFvsReader({ token: 't', fetcher: denied.fetcher })({ name: 'Blentt', code: 'BLT' }, { foco: 'resumo' });
  assert.equal(result.status, 'error');
  assert.ok(result.status === 'error' && result.message.startsWith('a chave de acesso foi recusada'));
  resetFvsWorksCache();
});
