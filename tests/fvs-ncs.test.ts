import test from 'node:test';
import assert from 'node:assert/strict';
import type { FvsLocal, FvsNc, FvsRead, FvsSheet, FvsWork } from '../src/domain/fvs';
import {
  filterNcs,
  fvsNcItems,
  fvsNcLinkLabel,
  groupNcsByContractor,
  ncCommitmentDraft,
  ncCommitmentName,
  ncInWeek,
  ncPavimentos,
  ncScheduleLabel,
  ncScheduleOf,
  NO_CONTRACTOR,
  type FvsNcItem,
  type FvsNcsResponse,
} from '../src/domain/fvs-ncs';

const TODAY = '2026-12-09';

const work: FvsWork = { id: 'obra-fvs', nome: 'Atmos', sigla: 'ATM', sienge_building_id: 32, fase: 'em_obra', ativo: true };
const locais: FvsLocal[] = [
  { id: 'torre', parent_id: null, nivel: 'Torre', nome: 'ÚNICA', ordem: 1, ativo: true },
  { id: 'pav5', parent_id: 'torre', nivel: 'Pavimento', nome: 'PAV 05', ordem: 5, ativo: true },
  { id: 'ap503', parent_id: 'pav5', nivel: 'Apartamento', nome: 'AP 503', ordem: 3, ativo: true },
  { id: 'pav7', parent_id: 'torre', nivel: 'Pavimento', nome: 'PAV 07', ordem: 7, ativo: true },
];
const sheet = (id: string, local: string, emp: [string, string] | null, codigo = '003', nome = 'Formas'): FvsSheet => ({
  ficha_id: id,
  ficha_modelo_id: 'm1',
  ficha_codigo: codigo,
  ficha_nome: nome,
  local_id: local,
  empreiteiro_id: emp?.[0] ?? null,
  empreiteiro_nome: emp?.[1] ?? null,
  status: 'assinada',
  situacao: null,
  data_ref: null,
  data_liberacao: null,
  vencimento: null,
  assinado_em: null,
});
const nc = (over: Partial<FvsNc> & { id: string }): FvsNc => ({
  numero: 1,
  ficha_id: 'f1',
  local_id: 'pav7',
  status: 'aberta',
  severidade: 'leve',
  descricao: 'Travamento das vigas com arame',
  origem: 'envio',
  data_abertura: '2026-12-01',
  data_prazo: '2026-12-12',
  data_encerramento: null,
  tipo_encerramento: null,
  empreiteiro_resolucao_id: null,
  ...over,
});
const read = (ncs: FvsNc[], fichas: FvsSheet[]): Extract<FvsRead, { status: 'ok' }> => ({
  status: 'ok',
  work,
  request: { foco: 'ncs' },
  readAt: '2026-12-09T10:00:00.000Z',
  ncs,
  fichas,
  locais,
});

const fichas = [
  sheet('f1', 'pav7', ['ajax', 'AJAX Empreiteira de Obras Ltda']),
  sheet('f2', 'ap503', ['gesso', 'Comercio e Aplicação de Gesso Minas Ltda'], '018', 'Revestimento cerâmico'),
  sheet('f3', 'pav5', null, '021', 'Forro de gesso'),
];

test('fvsNcItems: abertas com empreiteiro da resolução ou da ficha, local pelo caminho sem a raiz única; fechadas compactas', () => {
  const { open, closed } = fvsNcItems(
    read(
      [
        nc({ id: 'n3', numero: 3 }),
        nc({
          id: 'n12',
          numero: 12,
          ficha_id: 'f2',
          local_id: 'ap503',
          severidade: 'media',
          descricao: '  Rejunte  do box\nincompleto ',
          data_prazo: '2027-01-06',
        }),
        // Empreiteiro da resolução manda sobre o da ficha.
        nc({ id: 'n5', numero: 5, ficha_id: 'f2', local_id: 'pav5', empreiteiro_resolucao_id: 'ajax', severidade: 'grave' }),
        // Ficha sem empreiteiro: NC sem empreiteiro.
        nc({ id: 'n14', numero: 14, ficha_id: 'f3', local_id: null }),
        nc({ id: 'n1', numero: 1, status: 'corrigida', tipo_encerramento: 'resolucao', data_encerramento: '2026-12-05' }),
        nc({ id: 'n2', numero: 2, status: 'cancelada' }),
      ],
      fichas,
    ),
  );
  assert.deepEqual(
    open.map(i => [i.numero, i.contractorName, i.local, i.fichaCodigo, i.servico]),
    [
      [3, 'AJAX Empreiteira de Obras Ltda', 'PAV 07', '003', 'Formas'],
      [5, 'AJAX Empreiteira de Obras Ltda', 'PAV 05', '018', 'Revestimento cerâmico'],
      [12, 'Comercio e Aplicação de Gesso Minas Ltda', 'PAV 05 › AP 503', '018', 'Revestimento cerâmico'],
      // Sem local na NC, vale o da ficha.
      [14, '', 'PAV 05', '021', 'Forro de gesso'],
    ],
  );
  assert.equal(open[2].descricao, 'Rejunte do box incompleto');
  assert.equal(open[3].contractorId, null);
  assert.deepEqual(closed, [
    { id: 'n1', numero: 1, status: 'corrigida', tipoEncerramento: 'resolucao', dataEncerramento: '2026-12-05', resolvedBy: null },
    { id: 'n2', numero: 2, status: 'cancelada', tipoEncerramento: null, dataEncerramento: null, resolvedBy: null },
  ]);
});

const items: FvsNcItem[] = fvsNcItems(
  read(
    [
      nc({ id: 'n3', numero: 3 }),
      nc({ id: 'n5', numero: 5, severidade: 'grave', data_prazo: '2026-12-01' }),
      nc({
        id: 'n12',
        numero: 12,
        ficha_id: 'f2',
        local_id: 'ap503',
        severidade: 'media',
        descricao: 'Rejunte do box incompleto',
        data_prazo: '2027-01-06',
      }),
      nc({ id: 'n14', numero: 14, ficha_id: 'f3', local_id: 'pav5', descricao: 'Forro com emenda aparente' }),
    ],
    fichas,
  ),
).open;

test('groupNcsByContractor: mais NCs primeiro, grafia do cadastro quando o nome casa, sem empreiteiro no fim', () => {
  const groups = groupNcsByContractor(items, ['AJAX Empreiteira', 'Hidrotec'], TODAY);
  assert.deepEqual(
    groups.map(g => [g.key, g.company, g.registered, g.counts]),
    [
      ['ajax', 'AJAX Empreiteira', true, { open: 2, correcting: 0, grave: 1, overdue: 1 }],
      ['gesso', 'Comercio e Aplicação de Gesso Minas Ltda', false, { open: 1, correcting: 0, grave: 0, overdue: 0 }],
      [NO_CONTRACTOR, '', false, { open: 1, correcting: 0, grave: 0, overdue: 0 }],
    ],
  );
  // Com "GESSO MINAS" no cadastro, o nome longo da FVS casa com ele.
  assert.equal(groupNcsByContractor(items, ['GESSO MINAS'], TODAY).find(g => g.key === 'gesso')?.company, 'GESSO MINAS');
});

test('filtros: vencidas, graves, sem empreiteiro, pavimento e busca sem acento', () => {
  const ids = (list: FvsNcItem[]) => list.map(i => i.numero);
  assert.deepEqual(ids(filterNcs(items, { situacao: 'vencidas' }, TODAY)), [5]);
  assert.deepEqual(ids(filterNcs(items, { situacao: 'graves' }, TODAY)), [5]);
  assert.deepEqual(ids(filterNcs(items, { situacao: 'sem_empreiteiro' }, TODAY)), [14]);
  assert.deepEqual(ids(filterNcs(items, { situacao: 'abertas', pavimento: 'PAV 05' }, TODAY)), [12, 14]);
  assert.deepEqual(ids(filterNcs(items, { situacao: 'abertas', busca: 'CERAMICO' }, TODAY)), [12]);
  assert.deepEqual(ids(filterNcs(items, { situacao: 'abertas', busca: '14' }, TODAY)), [14]);
  assert.deepEqual(ncPavimentos(items), ['PAV 05', 'PAV 07']);
});

test('ncCommitmentName: número, descrição e local; descrição longa é cortada; sem número e sem local', () => {
  assert.equal(ncCommitmentName(items[2]), 'NC 12 · Rejunte do box incompleto (PAV 05 › AP 503)');
  assert.equal(ncCommitmentName({ numero: null, descricao: 'x', local: '' }), 'NC · x');
  const long = ncCommitmentName({ numero: 7, descricao: 'a'.repeat(300), local: 'PAV 01' });
  assert.ok(long.length <= 140, `${long.length}`);
  assert.ok(long.endsWith('… (PAV 01)'));
  assert.equal(ncCommitmentName({ numero: 1, descricao: '   ', local: '' }), 'NC 1 · não conformidade');
});

test('ncCommitmentDraft: começa na segunda, termina no prazo se ele cair na semana, senão no próprio início', () => {
  const group = { company: 'AJAX Empreiteira' };
  // Prazo 12/12 (sábado) dentro da semana de 07/12.
  assert.deepEqual(ncCommitmentDraft(items[0], group, { weekStart: '2026-12-07' }), {
    name: 'NC 3 · Travamento das vigas com arame (PAV 07)',
    supplier: 'AJAX Empreiteira',
    startDate: '2026-12-07',
    endDate: '2026-12-12',
    teamId: null,
    localId: null,
    fvsNcId: 'n3',
  });
  // Prazo vencido (01/12): termina no início.
  assert.equal(ncCommitmentDraft(items[1], group, { weekStart: '2026-12-07', startDate: '2026-12-08' }).endDate, '2026-12-08');
  // Prazo longe (06/01): termina no início.
  assert.equal(ncCommitmentDraft(items[2], group, { weekStart: '2026-12-07' }).endDate, '2026-12-07');
  // Equipe e local vêm de quem chama; fim explícito antes do início vira o início.
  const draft = ncCommitmentDraft(items[2], group, {
    weekStart: '2026-12-07',
    startDate: '2026-12-09',
    endDate: '2026-12-08',
    teamId: 't1',
    localId: 'l1',
  });
  assert.deepEqual([draft.endDate, draft.teamId, draft.localId], ['2026-12-09', 't1', 'l1']);
});

test('ncScheduleOf, ncInWeek e ncScheduleLabel: a linha mais recente dá a marca', () => {
  const schedule = ncScheduleOf([
    { fvsNcId: 'n3', weekStart: '2026-12-07' },
    { fvsNcId: 'n5', weekStart: '2026-11-30', fulfilled: false },
    { fvsNcId: 'n5', weekStart: '2026-12-07' },
    { fvsNcId: undefined, weekStart: '2026-12-07', fulfilled: true },
    { fvsNcId: 'n12', weekStart: '2026-11-23', fulfilled: true },
  ]);
  const weekNumber = (start: string) => ({ '2026-11-23': 47, '2026-11-30': 48, '2026-12-07': 49 })[start] ?? 0;
  assert.deepEqual(ncScheduleLabel(schedule.get('n3'), weekNumber), { tone: 'planned', label: 'na semana 49' });
  assert.deepEqual(ncScheduleLabel(schedule.get('n5'), weekNumber), { tone: 'planned', label: 'na semana 49' });
  assert.deepEqual(ncScheduleLabel(schedule.get('n12'), weekNumber), { tone: 'done', label: 'Sim na semana 47' });
  assert.deepEqual(ncScheduleLabel(ncScheduleOf([{ fvsNcId: 'x', weekStart: '2026-11-30', fulfilled: false }]).get('x'), weekNumber), {
    tone: 'missed',
    label: 'Não na semana 48',
  });
  assert.equal(ncScheduleLabel(undefined, weekNumber), null);
  assert.equal(ncInWeek(schedule.get('n5'), '2026-12-07'), true);
  assert.equal(ncInWeek(schedule.get('n5'), '2026-12-14'), false);
  assert.equal(ncInWeek(undefined, '2026-12-07'), false);
});

test('fvsNcLinkLabel: aberta, resolvida em dd/mm, concessão, cancelada e desconhecida', () => {
  const response: FvsNcsResponse = {
    available: true,
    readAt: '2026-12-09T10:00:00.000Z',
    fvsWork: 'Atmos',
    open: items,
    closed: [
      { id: 'r', numero: 1, status: 'corrigida', tipoEncerramento: 'resolucao', dataEncerramento: '2026-12-05', resolvedBy: null },
      { id: 'c', numero: 2, status: 'fechada', tipoEncerramento: 'concessao', dataEncerramento: '2026-12-06', resolvedBy: null },
      { id: 'x', numero: 3, status: 'cancelada', tipoEncerramento: null, dataEncerramento: null, resolvedBy: null },
    ],
    links: [],
  };
  assert.deepEqual(fvsNcLinkLabel('n3', response), { tone: 'open', label: 'NC aberta na FVS', suggestDone: false });
  assert.deepEqual(fvsNcLinkLabel('r', response), { tone: 'resolved', label: 'NC resolvida na FVS em 05/12', suggestDone: true });
  assert.deepEqual(fvsNcLinkLabel('c', response), { tone: 'concession', label: 'NC encerrada por concessão na FVS', suggestDone: true });
  assert.deepEqual(fvsNcLinkLabel('x', response), { tone: 'cancelled', label: 'NC cancelada na FVS', suggestDone: false });
  assert.deepEqual(fvsNcLinkLabel('nope', response), { tone: 'unknown', label: 'NC da FVS', suggestDone: false });
  assert.deepEqual(fvsNcLinkLabel('n3', undefined).tone, 'unknown');
  assert.deepEqual(fvsNcLinkLabel('n3', { available: false, reason: 'unconfigured', message: 'x' }).tone, 'unknown');
});
