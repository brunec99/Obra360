import test from 'node:test';
import assert from 'node:assert/strict';
import type { FvsLocal, FvsNc, FvsRead, FvsWork } from '../src/domain/fvs';
import { fvsNcItems, fvsNcLinkLabel, groupNcsByContractor, ncKind, type FvsNcItem } from '../src/domain/fvs-ncs';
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

test('fvsNcItems: nome, CNPJ, código, serviço e tipo vindos da própria NC (sem ficha) e quem resolveu', () => {
  const { open, closed } = fvsNcItems(
    read([
      nc({
        id: 'a',
        numero: 5,
        empreiteiro_id: 'h-alfa',
        empreiteiro_nome: 'ALFA FORMAS LTDA',
        empreiteiro_cnpj: '12.345.678/0001-90',
        ficha_codigo: '003',
        servico: 'Formas',
        tipo: 'ficha',
      }),
      nc({ id: 'b', numero: 6, empreiteiro_resolucao_id: 'h-gesso', empreiteiro_resolucao_nome: 'GESSO MINAS', tipo: 'apontamento' }),
      nc({ id: 'c', numero: 7, status: 'corrigida', data_encerramento: '2026-12-08', resolvido_por_nome: 'Fulano de Tal' }),
      nc({ id: 'd', numero: 8, status: 'corrigida', resolvido_por: '0b7e4c1e-1111-4a2b-9c3d-123456789abc' }),
    ]),
  );
  assert.deepEqual(
    open.map(i => [i.id, i.contractorId, i.contractorName, i.contractorCnpj, i.fichaCodigo, i.servico, i.tipo]),
    [
      ['a', 'h-alfa', 'ALFA FORMAS LTDA', '12345678000190', '003', 'Formas', 'ficha'],
      ['b', 'h-gesso', 'GESSO MINAS', null, null, null, 'apontamento'],
    ],
  );
  assert.deepEqual(
    closed.map(c => [c.id, c.resolvedBy]),
    [
      ['c', 'Fulano de Tal'],
      ['d', null],
    ],
  );
  assert.equal(
    fvsNcLinkLabel('c', { available: true, readAt: '', fvsWork: 'Atmos', open, closed, links: [] }).label,
    'NC resolvida na FVS em 08/12 por Fulano de Tal',
  );
  assert.equal(ncKind('Apontamento'), 'apontamento');
  assert.equal(ncKind('nc_ficha'), 'ficha');
  assert.equal(ncKind('outro'), null);
});

test('groupNcsByContractor: com ligação o grupo usa a empresa ligada e o CNPJ dela; sem, pelo nome ou fora', () => {
  const item = (id: string, contractorId: string, contractorName: string): FvsNcItem => ({
    id,
    numero: 1,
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
