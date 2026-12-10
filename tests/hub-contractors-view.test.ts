import test from 'node:test';
import assert from 'node:assert/strict';
import {
  contractorKey,
  WORK_CONTRACTORS_MESSAGES,
  type ContractorLink,
  type HubContractor,
  type WorkContractorsResponse,
} from '../src/domain/hub-contractors';
import {
  activeWorkersLabel,
  hubPortalView,
  linkedLabel,
  linkedManyLabel,
  linkSuggestionsLabel,
  needsLink,
  openNcsLabel,
  pickerChoices,
  PORTAL_ANCHOR,
  preselectedChoice,
  REGISTER_TEAM,
  registerPlan,
  suggestionsLabel,
} from '../src/modules/configuracoes/hub-contractors-view';

/** Regras de tela da ligação ao portal do Hub em "Empreiteiros e equipes" (10/12/2026). */

const hub = (hubId: string, name: string, extra: Partial<HubContractor> = {}): HubContractor => ({
  hubId,
  name,
  cnpj: null,
  openNcs: null,
  activeWorkers: null,
  ...extra,
});
const company = (name: string) => ({ key: contractorKey(name), company: name });
const link = (name: string, hubId: string, hubName: string): ContractorLink => ({
  workId: 'w1',
  companyKey: contractorKey(name),
  company: name,
  hubId,
  cnpj: null,
  hubName,
  linkedBy: null,
  linkedAt: '2026-12-10T12:00:00.000Z',
});

const companies = [company('ATR'), company('Calhas Parolin'), company('Gesso Minas'), company('Hidrotec'), { key: '', company: '' }];
const contractors = [
  hub('h1', 'HIDROTEC INSTALAÇÕES LTDA', { cnpj: '12345678000190', openNcs: 3 }),
  hub('h2', 'CALHAS PAROLIM LTDA'),
  hub('h3', 'Delta Pinturas', { openNcs: 1, activeWorkers: 4 }),
];
const response = (over: Partial<WorkContractorsResponse> = {}): WorkContractorsResponse => ({
  available: true,
  links: [link('Calhas Parolin', 'h2', 'CALHAS PAROLIM LTDA')],
  hub: { status: 'ok', readAt: '2026-12-10T12:00:00.000Z', contractors },
  ...over,
});

test('com o portal lido: ligada, sugestão, não ligada, própria, sem cadastro, contagem e lote', () => {
  const view = hubPortalView(response(), companies);
  assert.equal(view.linkable, true);
  assert.equal(view.notice, undefined);
  assert.equal(view.emptyHub, false);
  assert.equal(view.byKey.get(contractorKey('Calhas Parolin'))?.state, 'linked');
  assert.equal(view.byKey.get(contractorKey('Hidrotec'))?.state, 'suggested');
  assert.equal(view.byKey.get(contractorKey('Hidrotec'))?.hub?.hubId, 'h1');
  assert.equal(view.byKey.get(contractorKey('Gesso Minas'))?.state, 'unlinked');
  assert.equal(view.byKey.get('atr')?.state, 'own');
  assert.equal(view.byKey.has(''), false, 'empresa não informada fica sem situação');
  assert.deepEqual(view.counts, { companies: 3, linked: 1, suggested: 1 });
  assert.equal(view.percent, 33);
  assert.deepEqual(view.suggestions, [{ company: 'Hidrotec', hubId: 'h1' }]);
  assert.deepEqual(
    view.hubOnly.map(h => h.hubId),
    ['h3'],
  );
  assert.deepEqual([...view.liveKeys].sort(), ['atr', 'calhas parolin', 'gesso minas', 'hidrotec']);
});

test('"Só não ligados" deixa só quem ainda pode ser ligado', () => {
  const view = hubPortalView(response(), companies);
  assert.equal(needsLink(view, contractorKey('Hidrotec')), true);
  assert.equal(needsLink(view, contractorKey('Gesso Minas')), true);
  assert.equal(needsLink(view, contractorKey('Calhas Parolin')), false);
  assert.equal(needsLink(view, 'atr'), false);
  assert.equal(needsLink(view, ''), false);
});

test('portal fora do ar: aviso na faixa, ligações gravadas sem ações, sem sugestões nem lista do portal', () => {
  const view = hubPortalView(response({ hub: { status: 'unavailable', message: WORK_CONTRACTORS_MESSAGES.unconfigured } }), companies);
  assert.equal(view.linkable, false);
  assert.equal(view.notice, WORK_CONTRACTORS_MESSAGES.unconfigured);
  assert.equal(view.byKey.get(contractorKey('Calhas Parolin'))?.state, 'linked');
  assert.equal(view.byKey.get(contractorKey('Calhas Parolin'))?.hub, undefined);
  assert.equal(view.byKey.get(contractorKey('Hidrotec'))?.state, 'unlinked');
  assert.deepEqual(view.suggestions, []);
  assert.deepEqual(view.hubOnly, []);
  assert.equal(view.emptyHub, false);
});

test('migração faltando: o aviso da migração vale mesmo com o portal lido', () => {
  const view = hubPortalView(response({ available: false, links: [] }), companies);
  assert.equal(view.linkable, false);
  assert.equal(view.notice, WORK_CONTRACTORS_MESSAGES.migration);
  assert.deepEqual(view.suggestions, []);
  assert.deepEqual(view.hubOnly, []);
});

test('portal lido sem empreiteiros na obra', () => {
  const view = hubPortalView(
    response({ links: [], hub: { status: 'ok', readAt: '2026-12-10T12:00:00.000Z', contractors: [] } }),
    companies,
  );
  assert.equal(view.linkable, true);
  assert.equal(view.emptyHub, true);
  assert.equal(view.percent, 0);
});

test('janela: parecidos primeiro, os de outra empresa por último e sem escolha, busca por nome ou CNPJ', () => {
  const data = response();
  const view = hubPortalView(data, companies);
  const forHidrotec = pickerChoices(view, data, 'Hidrotec', '');
  assert.deepEqual(
    forHidrotec.map(c => [c.contractor.hubId, c.similar, c.takenBy ?? null]),
    [
      ['h1', true, null],
      ['h3', false, null],
      ['h2', false, 'Calhas Parolin'],
    ],
  );
  assert.equal(preselectedChoice(forHidrotec), 'h1');
  assert.equal(preselectedChoice(forHidrotec, 'h9'), undefined, 'ao trocar, nada vem marcado');
  assert.equal(preselectedChoice(pickerChoices(view, data, 'Gesso Minas', '')), undefined);
  // A empresa ligada vê o próprio empreiteiro como livre (é o "ligado agora").
  assert.equal(pickerChoices(view, data, 'Calhas Parolin', '').find(c => c.contractor.hubId === 'h2')?.takenBy, undefined);
  assert.deepEqual(
    pickerChoices(view, data, 'Gesso Minas', '345.678').map(c => c.contractor.hubId),
    ['h1'],
  );
  assert.deepEqual(
    pickerChoices(view, data, 'Gesso Minas', 'delta').map(c => c.contractor.hubId),
    ['h3'],
  );
  assert.deepEqual(pickerChoices(view, response({ hub: { status: 'unavailable', message: 'fora' } }), 'Hidrotec', ''), []);
});

test('janela: ligação de empresa que saiu do cadastro não prende o empreiteiro', () => {
  const data = response({ links: [link('Calhas Parolin', 'h2', 'CALHAS PAROLIM LTDA'), link('Empresa Antiga', 'h3', 'Delta Pinturas')] });
  const view = hubPortalView(data, companies);
  assert.equal(pickerChoices(view, data, 'Gesso Minas', '').find(c => c.contractor.hubId === 'h3')?.takenBy, undefined);
});

test('"Cadastrar na obra": razão social do portal, equipe Geral de capacidade 1, recusa duplicata e mão de obra própria', () => {
  assert.deepEqual(REGISTER_TEAM, { name: 'Geral', weeklyCapacity: 1 });
  assert.deepEqual(registerPlan(hub('h3', '  Delta   Pinturas '), companies), { company: 'Delta Pinturas' });
  const duplicate = registerPlan(hub('h9', 'HIDROTEC'), companies);
  assert.ok('error' in duplicate && duplicate.error.includes('Hidrotec já está no cadastro'));
  const own = registerPlan(hub('h8', 'ATR Mozine'), companies);
  assert.ok('error' in own && own.error.includes('própria'));
  assert.ok('error' in registerPlan(hub('h7', '   '), companies));
});

test('textos da faixa e da linha', () => {
  assert.equal(PORTAL_ANCHOR, 'portal-hub');
  assert.equal(linkedLabel({ linked: 3, companies: 7 }), '3 de 7 ligados');
  assert.equal(linkedLabel({ linked: 0, companies: 1 }), '0 de 1 ligado');
  assert.equal(suggestionsLabel(1), '1 sugestão pelo nome');
  assert.equal(suggestionsLabel(4), '4 sugestões pelo nome');
  assert.equal(linkSuggestionsLabel(1), 'Ligar a sugestão');
  assert.equal(linkSuggestionsLabel(4), 'Ligar as 4 sugestões');
  assert.equal(openNcsLabel(null), '');
  assert.equal(openNcsLabel(0), 'nenhuma NC aberta');
  assert.equal(openNcsLabel(1), '1 NC aberta');
  assert.equal(openNcsLabel(5), '5 NCs abertas');
  assert.equal(activeWorkersLabel(undefined), '');
  assert.equal(activeWorkersLabel(1), '1 colaborador ativo');
  assert.equal(activeWorkersLabel(12), '12 colaboradores ativos');
  assert.equal(linkedManyLabel(1), '1 empreiteiro ligado ao portal pelo nome.');
  assert.equal(linkedManyLabel(3), '3 empreiteiros ligados ao portal pelo nome.');
});
