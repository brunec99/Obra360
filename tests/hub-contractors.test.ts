import test from 'node:test';
import assert from 'node:assert/strict';
import type { FvsLocal, FvsNc, FvsRead, FvsSheet, FvsWork } from '../src/domain/fvs';
import { fvsNcItems, fvsNcLinkLabel, groupNcsByContractor, type FvsNcItem } from '../src/domain/fvs-ncs';
import {
  cnpjDigits,
  companyForHub,
  contractorKey,
  contractorLinksView,
  formatCnpj,
  hubChoicesFor,
  planContractorLinks,
  type ContractorLink,
  type HubContractor,
} from '../src/domain/hub-contractors';
import { textKey } from '../src/modules/curto-prazo/sheet-view';
import { parseWorkContractorCommand } from '../src/application/use-cases/work-contractors';

/* Etapa 2 (10/12/2026): empresas da obra ligadas ao cadastro único do Hub, regras do modelo "Empreiteiros ligados ao
 * portal" (A1–A8, B1–B5). Nomes e CNPJs fictícios. */

const hub = (hubId: string, name: string, cnpj: string | null = null, openNcs: number | null = null): HubContractor => ({
  hubId,
  name,
  cnpj,
  openNcs,
  activeWorkers: null,
});
const link = (company: string, hubId: string, cnpj: string | null = '12345678000190'): ContractorLink => ({
  workId: 'w1',
  companyKey: contractorKey(company),
  company,
  hubId,
  cnpj,
  hubName: `${company.toUpperCase()} LTDA`,
  linkedBy: 'u1',
  linkedAt: '2026-12-10T12:00:00.000Z',
});
const companies = (...names: string[]) => names.map(company => ({ key: contractorKey(company), company }));

test('contractorKey é a mesma chave do cadastro (textKey) e o CNPJ só vale com 14 dígitos', () => {
  for (const name of ['Hidrotec ', 'HIDROTEC', 'Gesso  Minas', 'Construção Álvares', '']) assert.equal(contractorKey(name), textKey(name));
  assert.equal(cnpjDigits('12.345.678/0001-90'), '12345678000190');
  assert.equal(cnpjDigits('123'), null);
  assert.equal(cnpjDigits(null), null);
  assert.equal(formatCnpj('12345678000190'), '12.345.678/0001-90');
  assert.equal(formatCnpj(null), '');
});

test('contractorLinksView: ligada, sugestão pelo nome, ambígua, própria, só no Hub e ligação órfã ignorada', () => {
  const view = contractorLinksView(
    companies('Alfa Formas', 'Gesso Minas', 'Pinturas Serra', 'ATR', 'Hidro'),
    [link('Alfa Formas', 'h-alfa'), link('Empresa que saiu', 'h-velha')],
    [
      hub('h-alfa', 'ALFA FORMAS E ESCORAMENTOS LTDA'),
      hub('h-gesso', 'GESSO MINAS ACABAMENTOS EIRELI', '23456789000101', 6),
      hub('h-velha', 'EMPRESA QUE SAIU LTDA'),
      hub('h-hidro1', 'HIDRO INSTALAÇÕES LTDA'),
      hub('h-hidro2', 'HIDRO SERVIÇOS LTDA'),
      hub('h-novo', 'NOVA FACHADAS LTDA', null, 5),
    ],
  );
  const state = Object.fromEntries(view.rows.map(r => [r.company, r.state]));
  assert.deepEqual(state, {
    'Alfa Formas': 'linked',
    'Gesso Minas': 'suggested',
    'Pinturas Serra': 'unlinked',
    ATR: 'own',
    Hidro: 'unlinked',
  });
  assert.equal(view.rows.find(r => r.company === 'Gesso Minas')?.hub?.hubId, 'h-gesso');
  assert.equal(view.rows.find(r => r.company === 'Hidro')?.ambiguous, true);
  assert.equal(view.rows.find(r => r.company === 'Alfa Formas')?.hub?.name, 'ALFA FORMAS E ESCORAMENTOS LTDA');
  // A ligação órfã não ocupa o empreiteiro; ele volta para "no portal, sem cadastro aqui". Os parecidos com uma
  // empresa sem ligação (Hidro) não entram nessa lista.
  assert.deepEqual(
    view.hubOnly.map(h => h.hubId),
    ['h-novo', 'h-velha'],
  );
  assert.deepEqual(view.counts, { companies: 4, linked: 1, suggested: 1 });
});

test('contractorLinksView: o mesmo empreiteiro parecido com duas empresas não vira sugestão de nenhuma', () => {
  const view = contractorLinksView(companies('GMO', 'GMO Construção'), [], [hub('h-gmo', 'GMO CONSTRUCAO CIVIL EIRELI')]);
  assert.deepEqual(
    view.rows.map(r => r.state),
    ['unlinked', 'unlinked'],
  );
});

test('hubChoicesFor: parecidos primeiro, ocupados por último e travados, busca por nome e por CNPJ', () => {
  const list = [
    hub('a', 'PINTAR ACABAMENTOS', '56789012000134'),
    hub('b', 'SERRA PINTURA PREDIAL LTDA', '45678901000123'),
    hub('c', 'ALFA FORMAS'),
  ];
  const links = [link('Alfa Formas', 'c')];
  const choices = hubChoicesFor('Pinturas Serra', links, list);
  assert.deepEqual(
    choices.map(c => [c.contractor.hubId, c.takenBy ?? '']),
    [
      ['a', ''],
      ['b', ''],
      ['c', 'Alfa Formas'],
    ],
  );
  assert.deepEqual(
    hubChoicesFor('Pinturas Serra', links, list, 'serra').map(c => c.contractor.hubId),
    ['b'],
  );
  assert.deepEqual(
    hubChoicesFor('Pinturas Serra', links, list, '45.678').map(c => c.contractor.hubId),
    ['b'],
  );
  // A própria ligação não aparece como "ocupada".
  assert.equal(hubChoicesFor('Alfa Formas', links, list).find(c => c.contractor.hubId === 'c')?.takenBy, undefined);
});

test('planContractorLinks: completa CNPJ e razão social pelo Hub e recusa o que quebra o um para um', () => {
  const context = {
    workId: 'w1',
    companies: ['Alfa Formas', 'alfa formas', 'Gesso Minas', 'ATR'],
    hub: [hub('h-alfa', 'ALFA FORMAS LTDA', '12345678000190'), hub('h-gesso', 'GESSO MINAS EIRELI')],
    actorId: 'u9',
    now: '2026-12-10T13:00:00.000Z',
  };
  const { upserts } = planContractorLinks([], [{ company: 'ALFA FORMAS', hubId: 'h-alfa' }], context);
  assert.deepEqual(upserts, [
    {
      workId: 'w1',
      companyKey: 'alfa formas',
      company: 'Alfa Formas',
      hubId: 'h-alfa',
      cnpj: '12345678000190',
      hubName: 'ALFA FORMAS LTDA',
      linkedBy: 'u9',
      linkedAt: '2026-12-10T13:00:00.000Z',
    },
  ]);
  assert.throws(() => planContractorLinks([], [{ company: 'Outra', hubId: 'h-alfa' }], context), /não está no cadastro/);
  assert.throws(() => planContractorLinks([], [{ company: 'ATR', hubId: 'h-alfa' }], context), /própria/);
  assert.throws(() => planContractorLinks([], [{ company: 'Gesso Minas', hubId: 'h-x' }], context), /não está no Hub/);
  assert.throws(
    () =>
      planContractorLinks(
        [],
        [
          { company: 'Alfa Formas', hubId: 'h-alfa' },
          { company: 'Gesso Minas', hubId: 'h-alfa' },
        ],
        context,
      ),
    /já está ligado a Alfa Formas/,
  );
  assert.throws(
    () => planContractorLinks([link('Alfa Formas', 'h-alfa')], [{ company: 'Gesso Minas', hubId: 'h-alfa' }], context),
    /já está ligado/,
  );
  assert.throws(() => planContractorLinks([], [], context), /Nenhuma/);
  // Trocar: a mesma empresa pode mudar de empreiteiro; ligação órfã (empresa fora do cadastro) não trava.
  assert.equal(
    planContractorLinks([link('Alfa Formas', 'h-alfa')], [{ company: 'Alfa Formas', hubId: 'h-gesso' }], context).upserts[0].hubId,
    'h-gesso',
  );
  assert.equal(planContractorLinks([link('Saiu', 'h-alfa')], [{ company: 'Gesso Minas', hubId: 'h-alfa' }], context).upserts.length, 1);
});

test('companyForHub: pelo portal, pelo nome, fora do cadastro; ligação órfã não vale', () => {
  const registered = ['Alfa Formas', 'Gesso Minas'];
  const links = [link('alfa  formas', 'h-alfa'), link('Saiu', 'h-saiu')];
  assert.deepEqual(companyForHub('h-alfa', 'QUALQUER NOME LTDA', links, registered), {
    company: 'Alfa Formas',
    via: 'portal',
    link: links[0],
  });
  assert.deepEqual(companyForHub('h-gesso', 'GESSO MINAS EIRELI', links, registered), { company: 'Gesso Minas', via: 'name' });
  assert.equal(companyForHub('h-saiu', 'SAIU LTDA', links, registered).via, 'outside');
  assert.deepEqual(companyForHub(null, 'HIDROTEC LTDA', links, registered), { company: 'HIDROTEC LTDA', via: 'outside' });
});

// ─── Painel de NCs com a etapa 2 ────────────────────────────────────────────────

const work: FvsWork = { id: 'obra-fvs', nome: 'Atmos', sigla: 'ATM', sienge_building_id: 32, fase: 'em_obra', ativo: true };
const locais: FvsLocal[] = [{ id: 'pav7', parent_id: null, nivel: 'Pavimento', nome: 'PAV 07', ordem: 7, ativo: true }];
const nc = (over: Partial<FvsNc> & { id: string }): FvsNc => ({
  numero: 1,
  ficha_id: null,
  local_id: 'pav7',
  status: 'aberta',
  severidade: 'leve',
  descricao: 'Escoras sem travamento',
  origem: 'envio',
  data_abertura: '2026-12-01',
  data_prazo: '2026-12-12',
  data_encerramento: null,
  tipo_encerramento: null,
  empreiteiro_resolucao_id: null,
  ...over,
});
const read = (ncs: FvsNc[]): Extract<FvsRead, { status: 'ok' }> => ({
  status: 'ok',
  work,
  request: { foco: 'ncs' },
  readAt: '2026-12-10T10:00:00.000Z',
  ncs,
  fichas: [],
  locais,
});

test('fvsNcItems: campos do manual (10/12/2026) — quem corrige, CNPJ, código, serviço, tipo_fvs e quem resolveu', () => {
  const { open, closed } = fvsNcItems(
    read([
      nc({
        id: 'a',
        numero: 5,
        empreiteiro_id: 'h-alfa',
        empreiteiro_nome: 'ALFA FORMAS LTDA',
        empreiteiro_cnpj: '12.345.678/0001-90',
        empreiteiro_ficha_id: 'h-outro',
        ficha_codigo: '003',
        servico: 'Formas',
        tipo_fvs: 'a',
      }),
      nc({ id: 'b', numero: 6, status: 'em_correcao', empreiteiro_id: 'h-gesso', empreiteiro_nome: 'GESSO MINAS', tipo_fvs: 'b' }),
      nc({
        id: 'c',
        numero: 7,
        status: 'corrigida',
        data_encerramento: '2026-12-08',
        empreiteiro_resolucao_id: 'h-alfa',
        empreiteiro_resolucao_nome: 'ALFA FORMAS LTDA',
      }),
      nc({ id: 'd', numero: 8, status: 'verificada', empreiteiro_id: null }),
    ]),
  );
  assert.deepEqual(
    open.map(i => [i.id, i.status, i.contractorId, i.contractorName, i.contractorCnpj, i.fichaCodigo, i.servico, i.tipo]),
    [
      ['a', 'aberta', 'h-alfa', 'ALFA FORMAS LTDA', '12345678000190', '003', 'Formas', 'ficha'],
      ['b', 'em_correcao', 'h-gesso', 'GESSO MINAS', null, null, null, 'apontamento'],
    ],
  );
  assert.deepEqual(
    closed.map(c => [c.id, c.status, c.resolvedBy]),
    [
      ['c', 'corrigida', 'ALFA FORMAS LTDA'],
      ['d', 'verificada', null],
    ],
  );
  const response = { available: true as const, readAt: '', fvsWork: 'Atmos', open, closed, links: [] };
  assert.equal(fvsNcLinkLabel('c', response).label, 'NC resolvida na FVS em 08/12 por ALFA FORMAS LTDA');
  assert.equal(fvsNcLinkLabel('d', response).tone, 'resolved');
  assert.equal(fvsNcLinkLabel('b', response).label, 'NC em correção na FVS');
  assert.equal(fvsNcLinkLabel('a', response).label, 'NC aberta na FVS');
});

test('fvsNcItems: empreiteiro_id vazio é "Sem empreiteiro" (ATR ou nome digitado), sem cair no empreiteiro da ficha', () => {
  const { open } = fvsNcItems(
    read([
      nc({ id: 'atr', numero: 1, empreiteiro_id: null, empreiteiro_ficha_id: 'h-alfa', responsavel_tipo: 'interno' }),
      nc({ id: 'dig', numero: 2, empreiteiro_id: null, responsavel_tipo: 'terceiro', responsavel_nome: ' João  Eletricista ' }),
      nc({ id: 'nin', numero: 3, empreiteiro_id: null }),
    ]),
  );
  assert.deepEqual(
    open.map(i => [i.id, i.contractorId, i.contractorName, i.otherResponsible]),
    [
      ['atr', null, '', 'ATR'],
      ['dig', null, '', 'João Eletricista'],
      ['nin', null, '', null],
    ],
  );
  const groups = groupNcsByContractor(open, ['Alfa'], '2026-12-10');
  assert.deepEqual(
    groups.map(g => [g.key, g.counts.open]),
    [['', 3]],
  );
});

test('fvsNcItems: NC que a FVS esconde (nas_leituras_da_fvs = false) fica fora; em correção conta no grupo', () => {
  const { open, closed } = fvsNcItems(
    read([
      nc({ id: 'v', numero: 1, empreiteiro_id: 'h-alfa', empreiteiro_nome: 'ALFA', nas_leituras_da_fvs: true }),
      nc({ id: 'x', numero: 2, empreiteiro_id: 'h-alfa', empreiteiro_nome: 'ALFA', nas_leituras_da_fvs: false }),
      nc({ id: 'y', numero: 3, status: 'corrigida', nas_leituras_da_fvs: false }),
      nc({ id: 'z', numero: 4, status: 'em_correcao', empreiteiro_id: 'h-alfa', empreiteiro_nome: 'ALFA' }),
    ]),
  );
  assert.deepEqual(
    open.map(i => i.id),
    ['v', 'z'],
  );
  assert.equal(closed.length, 0);
  const [group] = groupNcsByContractor(open, ['Alfa'], '2026-12-10');
  assert.deepEqual(group.counts, { open: 2, correcting: 1, grave: 0, overdue: 0 });
});

test('fvsNcItems: leitura antiga, sem os campos de 10/12/2026, usa o empreiteiro da ficha', () => {
  const sheet: FvsSheet = {
    ficha_id: 'f1',
    ficha_modelo_id: null,
    ficha_codigo: '010',
    ficha_nome: 'Alvenaria',
    local_id: null,
    empreiteiro_id: 'h-beta',
    empreiteiro_nome: 'BETA',
    status: 'assinada',
    situacao: null,
    data_ref: null,
    data_liberacao: null,
    vencimento: null,
    assinado_em: null,
  };
  const { open } = fvsNcItems({ ...read([nc({ id: 'old', ficha_id: 'f1' })]), fichas: [sheet] });
  assert.deepEqual(
    open.map(i => [i.contractorId, i.contractorName, i.servico, i.tipo]),
    [['h-beta', 'BETA', 'Alvenaria', null]],
  );
});

test('groupNcsByContractor: com ligação o grupo usa a empresa ligada e o CNPJ dela; sem, pelo nome ou fora', () => {
  const item = (id: string, contractorId: string, contractorName: string): FvsNcItem => ({
    id,
    numero: 1,
    status: 'aberta',
    descricao: 'x',
    severidade: 'leve',
    dataAbertura: null,
    dataPrazo: null,
    local: '',
    fichaCodigo: null,
    servico: null,
    contractorId,
    contractorName,
    contractorCnpj: null,
    otherResponsible: null,
    tipo: null,
    origem: null,
  });
  const groups = groupNcsByContractor(
    [item('1', 'h-alfa', 'ALFA FORMAS E ESCORAMENTOS'), item('2', 'h-gesso', 'GESSO MINAS EIRELI'), item('3', 'h-novo', 'HIDROTEC LTDA')],
    ['Alfa', 'Gesso Minas'],
    '2026-12-10',
    [link('Alfa', 'h-alfa')],
  );
  assert.deepEqual(
    groups.map(g => [g.key, g.company, g.via, g.registered, g.cnpj]),
    [
      ['h-alfa', 'Alfa', 'portal', true, '12345678000190'],
      ['h-gesso', 'Gesso Minas', 'name', true, null],
      ['h-novo', 'HIDROTEC LTDA', 'outside', false, null],
    ],
  );
});

test('parseWorkContractorCommand: os três comandos e as recusas', () => {
  assert.deepEqual(parseWorkContractorCommand({ type: 'link_contractor', workId: 'w', company: ' Alfa ', hubId: 'h' }), {
    type: 'link_contractor',
    workId: 'w',
    company: 'Alfa',
    hubId: 'h',
  });
  assert.equal(
    parseWorkContractorCommand({ type: 'link_contractors', workId: 'w', links: [{ company: 'A', hubId: 'h' }] }).type,
    'link_contractors',
  );
  assert.deepEqual(parseWorkContractorCommand({ type: 'unlink_contractor', workId: 'w', company: 'A' }), {
    type: 'unlink_contractor',
    workId: 'w',
    company: 'A',
  });
  assert.throws(() => parseWorkContractorCommand({ type: 'link_contractors', workId: 'w', links: [] }), /Lote/);
  assert.throws(() => parseWorkContractorCommand({ type: 'apagar', workId: 'w' }), /inválido/);
  assert.throws(() => parseWorkContractorCommand({ type: 'link_contractor', company: 'A', hubId: 'h' }), /workId/);
});
