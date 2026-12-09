import test from 'node:test';
import assert from 'node:assert/strict';
import type { PurchaseRow, PurchasesPortfolioWork, ServicePackagesEntry } from '../src/domain/purchases';
import { summarizePurchases } from '../src/domain/purchases';
import {
  addablePackages,
  cardCell,
  countUnlinked,
  DEFAULT_PURCHASES_PARAMS,
  draftChanged,
  draftOf,
  failedWorkLabels,
  filterPurchaseRows,
  footerText,
  hasPurchaseFilters,
  kpiCards,
  linksCommand,
  NO_PURCHASE_FILTERS,
  packageOptions,
  parseLeadTime,
  parsePurchasesParams,
  pickLinkWork,
  purchasesPath,
  purchasesSearch,
  responsibleOptions,
  serviceDetail,
  serviceSituation,
  statusChipText,
  statusOptions,
  suggestionLabel,
  toggleItem,
  toggleKpi,
  unlinkedSummary,
  withShowHidden,
  workOptions,
  worksWithoutLob,
  worksWithPurchases,
} from '../src/modules/dashboard/compras/purchases-view';

/** Aba Compras do Dashboard geral (09/12/2026). Terça-feira 08/12/2026, a data do modelo. */
const TODAY = '2026-12-08';

const row = (key: string, over: Partial<PurchaseRow> = {}): PurchaseRow => ({
  key,
  workId: 'tau',
  workCode: 'TAU',
  workName: 'Tauá',
  serviceId: 's1',
  serviceName: 'Estrutura: torre',
  packageId: 'grua',
  packageName: 'Grua / cremalheira',
  tag: 'eqp',
  leadTimeDays: 60,
  leadTimeOverridden: false,
  start: '2027-02-12',
  dueDate: '2027-02-11',
  startBy: '2026-11-17',
  started: false,
  status: 'atrasada',
  ...over,
});
const card = (over: Partial<NonNullable<PurchaseRow['card']>> = {}): NonNullable<PurchaseRow['card']> => ({
  id: 'c1',
  title: 'Comprar',
  status: 'todo',
  responsibleId: 'carla',
  responsibleName: 'Carla M.',
  dueDate: '2027-02-11',
  leadTimeDays: 60,
  matchedBy: 'package',
  ...over,
});
const ROWS: PurchaseRow[] = [
  row('tau:s1:grua'),
  row('tau:s2:aco', {
    serviceId: 's2',
    serviceName: 'Armação dos blocos',
    packageId: 'aco',
    packageName: 'Aço CA-50/60',
    tag: 'mat',
    leadTimeDays: 25,
    start: '2027-01-11',
    dueDate: '2027-01-08',
    startBy: '2026-12-03',
    status: 'atrasada',
  }),
  row('atm:s3:ceramica', {
    workId: 'atm',
    workCode: 'ATM',
    workName: 'Atmos',
    serviceId: 's3',
    serviceName: 'Cerâmica de piso',
    packageId: 'ceramica',
    packageName: 'Revestimentos cerâmicos',
    tag: 'mat',
    leadTimeDays: 45,
    start: '2027-01-04',
    dueDate: '2026-12-31',
    startBy: '2026-10-28',
    status: 'andamento',
    card: card({ id: 'c3', status: 'doing', responsibleId: 'diego', responsibleName: 'Diego P.' }),
  }),
  row('blt:s4:elet', {
    workId: 'blt',
    workCode: 'BLT',
    workName: 'Blentt',
    serviceId: 's4',
    serviceName: 'Instalações elétricas: enfiação',
    packageId: 'elet',
    packageName: 'Material elétrico',
    tag: 'mat',
    leadTimeDays: 30,
    leadTimeOverridden: true,
    start: '2027-03-01',
    dueDate: '2027-02-26',
    startBy: '2027-01-14',
    status: 'proximos',
    card: card({
      id: 'c4',
      status: 'paused',
      statusReason: 'aguardando projeto revisado',
      responsibleId: 'ana',
      responsibleName: 'Ana L.',
    }),
  }),
  row('tau:s5:elevador', {
    serviceId: 's5',
    serviceName: 'Montagem dos elevadores',
    packageId: 'elevador',
    packageName: 'Elevadores',
    tag: 'eqp',
    leadTimeDays: 120,
    start: '2027-08-02',
    dueDate: '2027-07-30',
    startBy: '2027-02-08',
    status: 'programada',
  }),
  row('atm:s6:elevador', {
    workId: 'atm',
    workCode: 'ATM',
    workName: 'Atmos',
    serviceId: 's6',
    serviceName: 'Montagem dos elevadores',
    packageId: 'elevador',
    packageName: 'Elevadores',
    tag: 'eqp',
    leadTimeDays: 120,
    start: '2027-02-01',
    dueDate: '2027-01-29',
    startBy: '2026-08-13',
    status: 'concluida',
    card: card({ id: 'c6', status: 'done', responsibleId: 'diego', responsibleName: 'Diego P.' }),
  }),
  row('blt:s7:aco', {
    workId: 'blt',
    workCode: 'BLT',
    workName: 'Blentt',
    serviceId: 's7',
    serviceName: 'Estrutura: cobertura',
    packageId: 'aco',
    packageName: 'Aço CA-50/60',
    tag: 'mat',
    leadTimeDays: 25,
    start: '2026-11-30',
    dueDate: '2026-11-27',
    startBy: '2026-10-23',
    started: true,
    status: 'iniciado',
    card: card({ id: 'c7', status: 'doing', responsibleId: 'ana', responsibleName: 'Ana L.' }),
  }),
  // Começa em 2028: fora da janela de 12 meses do cartão "Previstas".
  row('tau:s8:pintura', {
    serviceId: 's8',
    serviceName: 'Pintura externa',
    packageId: 'pintura',
    packageName: 'Pintura',
    tag: 'mat',
    leadTimeDays: 15,
    start: '2028-03-14',
    dueDate: '2028-03-13',
    startBy: '2028-02-21',
    status: 'programada',
    card: card({ id: 'c8', status: 'todo', matchedBy: 'tag', responsibleId: 'carla', responsibleName: 'Carla M.' }),
  }),
];
const work = (workId: string, code: string, over: Partial<PurchasesPortfolioWork> = {}): PurchasesPortfolioWork => ({
  workId,
  code,
  name: code,
  lobAvailable: true,
  servicesTotal: 10,
  servicesUnlinked: 0,
  canCreateCards: true,
  ...over,
});
const WORKS = [
  work('tau', 'TAU', { name: 'Tauá', servicesUnlinked: 9 }),
  work('atm', 'ATM', { name: 'Atmos', servicesUnlinked: 2 }),
  work('blt', 'BLT', { name: 'Blentt', servicesUnlinked: 4 }),
  work('bio', 'BIO', { name: 'Bioma', lobAvailable: false, servicesTotal: 0 }),
  work('esz', 'ESZ', { name: 'Essenza', lobAvailable: false, servicesTotal: 0 }),
];
const FAILED = ['esz'];
const keys = (rows: readonly PurchaseRow[]) => rows.map(r => r.key);
/** O que a página do servidor recebe em `searchParams`: chave repetida vira lista. */
const rawOf = (search: string) => {
  const raw: Record<string, string | string[]> = {};
  for (const [key, value] of new URLSearchParams(search)) raw[key] = key in raw ? [raw[key], value].flat() : value;
  return raw;
};

test('URL: lê e escreve os filtros e a tela, ignorando valor inválido', () => {
  assert.deepEqual(parsePurchasesParams({}), DEFAULT_PURCHASES_PARAMS);
  const params = parsePurchasesParams({
    visao: 'ligar',
    ligar: 'tau',
    obra: ['tau', 'atm', 'tau'],
    pacote: 'grua',
    etiqueta: ['eqp', 'xyz'],
    status: 'urgente',
    responsavel: 'carla',
    busca: 'grua',
    concluidas: '1',
    cartao: 'sem-card',
  });
  assert.deepEqual(params, {
    screen: 'ligar',
    linkWorkId: 'tau',
    filters: {
      works: ['tau', 'atm'],
      packageId: 'grua',
      tags: ['eqp'],
      status: 'urgente',
      responsibleId: 'carla',
      query: 'grua',
      showHidden: true,
      kpi: 'withoutCard',
    },
  });
  // Ida e volta: o endereço reproduz a visão (parâmetro repetido vira lista, como o `searchParams` do Next).
  assert.deepEqual(parsePurchasesParams(rawOf(purchasesSearch(params))), params);
  assert.equal(purchasesSearch(params).split('obra=').length - 1, 2);
  assert.equal(purchasesPath(DEFAULT_PURCHASES_PARAMS), '/dashboard/compras');
  assert.equal(purchasesPath({ ...DEFAULT_PURCHASES_PARAMS, screen: 'ligar' }), '/dashboard/compras?visao=ligar');
  assert.equal(
    purchasesPath({ ...DEFAULT_PURCHASES_PARAMS, filters: { ...NO_PURCHASE_FILTERS, kpi: 'late' } }),
    '/dashboard/compras?cartao=atrasadas',
  );
  // Status inválido e cartão desconhecido saem; "semcard" é aceito no status.
  assert.equal(parsePurchasesParams({ status: 'qualquer', cartao: 'nada' }).filters.status, '');
  assert.equal(parsePurchasesParams({ status: 'semcard' }).filters.status, 'semcard');
  assert.equal(parsePurchasesParams({ visao: 'outra' }).screen, 'lista');
});

test('filtros: concluídas e serviços iniciados só com a caixa marcada; obra, pacote, etiqueta, status, responsável e busca', () => {
  assert.deepEqual(keys(filterPurchaseRows(ROWS, NO_PURCHASE_FILTERS, TODAY)), [
    'tau:s1:grua',
    'tau:s2:aco',
    'atm:s3:ceramica',
    'blt:s4:elet',
    'tau:s5:elevador',
    'tau:s8:pintura',
  ]);
  assert.equal(filterPurchaseRows(ROWS, { ...NO_PURCHASE_FILTERS, showHidden: true }, TODAY).length, 8);
  assert.deepEqual(keys(filterPurchaseRows(ROWS, { ...NO_PURCHASE_FILTERS, works: ['atm', 'blt'] }, TODAY)), [
    'atm:s3:ceramica',
    'blt:s4:elet',
  ]);
  assert.deepEqual(keys(filterPurchaseRows(ROWS, { ...NO_PURCHASE_FILTERS, packageId: 'elevador' }, TODAY)), ['tau:s5:elevador']);
  assert.deepEqual(keys(filterPurchaseRows(ROWS, { ...NO_PURCHASE_FILTERS, tags: ['eqp'] }, TODAY)), ['tau:s1:grua', 'tau:s5:elevador']);
  assert.deepEqual(keys(filterPurchaseRows(ROWS, { ...NO_PURCHASE_FILTERS, status: 'atrasada' }, TODAY)), ['tau:s1:grua', 'tau:s2:aco']);
  // "Sem card" no status: sem card e fora das escondidas.
  assert.deepEqual(keys(filterPurchaseRows(ROWS, { ...NO_PURCHASE_FILTERS, status: 'semcard', showHidden: true }, TODAY)), [
    'tau:s1:grua',
    'tau:s2:aco',
    'tau:s5:elevador',
  ]);
  assert.deepEqual(keys(filterPurchaseRows(ROWS, { ...NO_PURCHASE_FILTERS, responsibleId: 'ana' }, TODAY)), ['blt:s4:elet']);
  // Busca sem acento e sem maiúsculas, em serviço, pacote e obra (sigla e nome).
  assert.deepEqual(keys(filterPurchaseRows(ROWS, { ...NO_PURCHASE_FILTERS, query: 'CERAMICA' }, TODAY)), ['atm:s3:ceramica']);
  assert.deepEqual(keys(filterPurchaseRows(ROWS, { ...NO_PURCHASE_FILTERS, query: 'taua' }, TODAY)), [
    'tau:s1:grua',
    'tau:s2:aco',
    'tau:s5:elevador',
    'tau:s8:pintura',
  ]);
  assert.deepEqual(keys(filterPurchaseRows(ROWS, { ...NO_PURCHASE_FILTERS, query: 'elev', works: ['tau'] }, TODAY)), ['tau:s5:elevador']);
});

test('cartões do topo: contam como a regra 9 e filtram a lista; clicar de novo limpa', () => {
  const summary = summarizePurchases(ROWS, TODAY);
  const cards = kpiCards(summary, worksWithPurchases(ROWS));
  assert.deepEqual(
    cards.map(c => [c.id, c.value]),
    [
      ['planned', 5], // a pintura de 2028 fica fora da janela de 12 meses
      ['late', 2],
      ['urgent', 0],
      ['withoutCard', 3],
    ],
  );
  assert.equal(cards[0].hint, 'em 3 obras');
  assert.equal(worksWithPurchases([]), 0);
  // O cartão "Previstas" recorta à janela; os demais, ao status ou à falta de card.
  assert.deepEqual(keys(filterPurchaseRows(ROWS, { ...NO_PURCHASE_FILTERS, kpi: 'planned' }, TODAY)), [
    'tau:s1:grua',
    'tau:s2:aco',
    'atm:s3:ceramica',
    'blt:s4:elet',
    'tau:s5:elevador',
  ]);
  assert.deepEqual(keys(filterPurchaseRows(ROWS, { ...NO_PURCHASE_FILTERS, kpi: 'late' }, TODAY)), ['tau:s1:grua', 'tau:s2:aco']);
  assert.deepEqual(keys(filterPurchaseRows(ROWS, { ...NO_PURCHASE_FILTERS, kpi: 'urgent' }, TODAY)), []);
  // "Sem card" não traz a concluída nem a iniciada mesmo com a caixa marcada.
  assert.deepEqual(keys(filterPurchaseRows(ROWS, { ...NO_PURCHASE_FILTERS, kpi: 'withoutCard', showHidden: true }, TODAY)), [
    'tau:s1:grua',
    'tau:s2:aco',
    'tau:s5:elevador',
  ]);
  assert.equal(toggleKpi(NO_PURCHASE_FILTERS, 'late').kpi, 'late');
  assert.equal(toggleKpi({ ...NO_PURCHASE_FILTERS, kpi: 'late' }, 'late').kpi, '');
  assert.equal(toggleKpi({ ...NO_PURCHASE_FILTERS, kpi: 'late' }, 'urgent').kpi, 'urgent');
});

test('ligar e desligar chips; "Limpar" só aparece com algum filtro; status escondido sai ao desmarcar a caixa', () => {
  assert.deepEqual(toggleItem(['a'], 'b'), ['a', 'b']);
  assert.deepEqual(toggleItem(['a', 'b'], 'a'), ['b']);
  assert.equal(hasPurchaseFilters(NO_PURCHASE_FILTERS), false);
  assert.equal(hasPurchaseFilters({ ...NO_PURCHASE_FILTERS, showHidden: true }), true);
  assert.equal(hasPurchaseFilters({ ...NO_PURCHASE_FILTERS, query: '  ' }), false);
  assert.equal(hasPurchaseFilters({ ...NO_PURCHASE_FILTERS, kpi: 'late' }), true);
  const hidden = withShowHidden({ ...NO_PURCHASE_FILTERS, status: 'concluida', showHidden: true }, false);
  assert.equal(hidden.status, '');
  assert.equal(hidden.showHidden, false);
  assert.equal(withShowHidden({ ...NO_PURCHASE_FILTERS, status: 'atrasada', showHidden: true }, false).status, 'atrasada');
  assert.equal(withShowHidden({ ...NO_PURCHASE_FILTERS, status: 'semcard' }, false).status, 'semcard');
});

test('opções dos filtros: obras com Linha de Balanço, pacotes e responsáveis presentes, status na ordem da regra 8', () => {
  assert.deepEqual(
    workOptions(WORKS).map(w => w.code),
    ['ATM', 'BLT', 'TAU'],
  );
  assert.deepEqual(
    packageOptions(ROWS).map(p => p.name),
    ['Aço CA-50/60', 'Elevadores', 'Grua / cremalheira', 'Material elétrico', 'Pintura', 'Revestimentos cerâmicos'],
  );
  assert.deepEqual(responsibleOptions(ROWS), [
    { id: 'ana', name: 'Ana L.' },
    { id: 'carla', name: 'Carla M.' },
    { id: 'diego', name: 'Diego P.' },
  ]);
  assert.deepEqual(
    statusOptions(false).map(o => o.value),
    ['atrasada', 'urgente', 'proximos', 'programada', 'andamento', 'semcard'],
  );
  assert.deepEqual(
    statusOptions(true).map(o => o.value),
    ['atrasada', 'urgente', 'proximos', 'programada', 'andamento', 'concluida', 'iniciado', 'semcard'],
  );
  assert.equal(statusOptions(false)[1].label, 'Urgente (30 dias)');
});

test('textos das células: status com os dias, serviço com início e entrega, card com motivo e "pede o pacote"', () => {
  assert.equal(statusChipText({ status: 'atrasada', startBy: '2026-11-17' }, TODAY), 'Atrasada');
  assert.equal(statusChipText({ status: 'urgente', startBy: '2026-12-16' }, TODAY), 'Urgente · 8 d');
  assert.equal(statusChipText({ status: 'proximos', startBy: '2027-01-14' }, TODAY), '37 dias');
  assert.equal(statusChipText({ status: 'andamento', startBy: '2027-01-14' }, TODAY), 'Em andamento');
  assert.equal(serviceDetail(ROWS[0]), 'início 12/02/2027 · entrega do card 11/02/2027');
  assert.deepEqual(cardCell(ROWS[0]), { text: 'sem card', missing: true, details: [] });
  assert.deepEqual(cardCell(ROWS[2]), { text: 'Fazendo', missing: false, details: [] });
  assert.deepEqual(cardCell(ROWS[3]), { text: 'Pausado', missing: false, details: ['Motivo: aguardando projeto revisado'] });
  assert.deepEqual(cardCell(ROWS[7]), { text: 'A fazer', missing: false, details: ['pede o pacote'] });
});

test('rodapé e avisos: o que ficou de fora, as obras sem Linha de Balanço e as que falharam', () => {
  const summary = summarizePurchases(ROWS, TODAY);
  assert.equal(
    footerText({ shown: 2, visible: 6, summary, showHidden: false, noLob: ['BIO'], readAt: '08/12/2026 14:10' }),
    '2 de 6 compras previstas · 1 concluída e 1 serviço já iniciado fora da lista · BIO sem Linha de Balanço · lido da Linha de Balanço agora, 08/12/2026 14:10',
  );
  assert.equal(
    footerText({ shown: 8, visible: 6, summary, showHidden: true, noLob: [], readAt: '08/12/2026 14:10' }),
    '8 de 6 compras previstas · 1 concluída e 1 serviço já iniciado na lista · lido da Linha de Balanço agora, 08/12/2026 14:10',
  );
  assert.equal(unlinkedSummary(WORKS), 'TAU tem 9 serviços sem pacote, BLT 4, ATM 2');
  assert.equal(unlinkedSummary([work('x', 'X', { servicesUnlinked: 1 })]), 'X tem 1 serviço sem pacote');
  assert.equal(unlinkedSummary([work('x', 'X')]), '');
  // Essenza falhou na leitura: não é "sem Linha de Balanço", é avisada à parte.
  assert.deepEqual(
    worksWithoutLob(WORKS, FAILED).map(w => w.code),
    ['BIO'],
  );
  assert.deepEqual(failedWorkLabels(WORKS, FAILED), ['ESZ']);
  assert.equal(pickLinkWork(WORKS, 'blt'), 'blt');
  assert.equal(pickLinkWork(WORKS, 'bio'), 'atm'); // sem Linha de Balanço: cai na primeira com ela
  assert.equal(pickLinkWork(WORKS, ''), 'atm');
  assert.equal(pickLinkWork([], 'tau'), '');
});

// ─── Tela 3 ────────────────────────────────────────────────────────────────────────────────────────

const PACKAGES = [
  { id: 'grua', name: 'Grua / cremalheira', tag: 'eqp' as const, leadTimeDays: 60, keywords: 'grua', active: true },
  { id: 'aco', name: 'Aço CA-50/60', tag: 'mat' as const, leadTimeDays: 25, keywords: 'aço', active: true },
  { id: 'velho', name: 'Pacote inativo', tag: 'mat' as const, leadTimeDays: 10, keywords: '', active: false },
].map(p => ({ ...p, orderIndex: 1, createdBy: 'u', createdAt: 't', updatedBy: 'u', updatedAt: 't' }));
const entry = (over: Partial<ServicePackagesEntry> = {}): ServicePackagesEntry => ({
  id: 's1',
  name: 'Estrutura: torre',
  start: '2027-02-12',
  started: false,
  noPurchase: false,
  links: [],
  suggestions: [],
  ...over,
});
const link = (packageId: string, leadTimeDays?: number) => ({
  id: `l-${packageId}`,
  workId: 'tau',
  serviceId: 's1',
  packageId,
  ...(leadTimeDays === undefined ? {} : { leadTimeDays }),
  createdBy: 'u',
  createdAt: 't',
});

test('rascunho da ligação: lead time vazio é o padrão do pacote, número vale, o resto é inválido', () => {
  assert.deepEqual(draftOf(entry({ links: [link('grua'), link('aco', 30)] })), [
    { packageId: 'grua', leadTime: '' },
    { packageId: 'aco', leadTime: '30' },
  ]);
  assert.equal(parseLeadTime(''), null);
  assert.equal(parseLeadTime(' 45 '), 45);
  assert.equal(parseLeadTime('0'), 0);
  assert.equal(parseLeadTime('999'), 999);
  assert.equal(parseLeadTime('1000'), undefined);
  assert.equal(parseLeadTime('-1'), undefined);
  assert.equal(parseLeadTime('2,5'), undefined);
  assert.equal(parseLeadTime('abc'), undefined);
});

test('comando do serviço: a lista inteira, lead time próprio só quando digitado, "não precisa" só sem pacote', () => {
  assert.deepEqual(
    linksCommand(
      's1',
      [
        { packageId: 'grua', leadTime: '' },
        { packageId: 'aco', leadTime: '30' },
      ],
      true,
    ),
    {
      serviceId: 's1',
      packages: [{ packageId: 'grua' }, { packageId: 'aco', leadTimeDays: 30 }],
      noPurchase: false,
    },
  );
  assert.deepEqual(linksCommand('s1', [], true), { serviceId: 's1', packages: [], noPurchase: true });
  assert.deepEqual(linksCommand('s1', [], false), { serviceId: 's1', packages: [], noPurchase: false });
  assert.deepEqual(linksCommand('s1', [{ packageId: 'grua', leadTime: 'x' }], false), {
    error: 'O lead time vai de 0 a 999 dias úteis.',
  });
});

test('o rascunho mudou? pacotes, lead time próprio e a marca', () => {
  const saved = entry({ links: [link('grua'), link('aco', 30)] });
  assert.equal(draftChanged(saved, draftOf(saved), false), false);
  assert.equal(draftChanged(saved, [{ packageId: 'grua', leadTime: '' }], false), true);
  assert.equal(
    draftChanged(
      saved,
      [
        { packageId: 'grua', leadTime: '61' },
        { packageId: 'aco', leadTime: '30' },
      ],
      false,
    ),
    true,
  );
  assert.equal(
    draftChanged(
      saved,
      [
        { packageId: 'grua', leadTime: '' },
        { packageId: 'aco', leadTime: '' },
      ],
      false,
    ),
    true,
  );
  assert.equal(
    draftChanged(
      saved,
      [
        { packageId: 'grua', leadTime: '' },
        { packageId: 'velho', leadTime: '30' },
      ],
      false,
    ),
    true,
  );
  // A marca só conta sem pacote: com pacotes no rascunho, `noPurchase` é ignorado.
  assert.equal(draftChanged(saved, draftOf(saved), true), false);
  assert.equal(draftChanged(entry(), [], true), true);
  assert.equal(draftChanged(entry({ noPurchase: true }), [], true), false);
  assert.equal(draftChanged(entry({ noPurchase: true }), [], false), true);
});

test('sugestões, pacotes que ainda dá para ligar e a situação do serviço', () => {
  assert.equal(suggestionLabel({ packageId: 'grua', reason: 'name' }), 'Sugerido pelo nome');
  assert.equal(suggestionLabel({ packageId: 'grua', reason: 'elsewhere', workLabel: 'BLT' }), 'Sugerido: igual na BLT');
  assert.equal(suggestionLabel({ packageId: 'grua', reason: 'elsewhere' }), 'Sugerido: igual na outra obra');
  // Só ativos e fora do rascunho, por nome.
  assert.deepEqual(
    addablePackages(PACKAGES, []).map(p => p.id),
    ['aco', 'grua'],
  );
  assert.deepEqual(
    addablePackages(PACKAGES, [{ packageId: 'aco', leadTime: '' }]).map(p => p.id),
    ['grua'],
  );
  assert.deepEqual(serviceSituation(entry()), { kind: 'sem_pacote', text: 'sem pacote' });
  assert.deepEqual(serviceSituation(entry({ links: [link('grua')] })), { kind: 'ligado', text: 'Ligado' });
  assert.deepEqual(serviceSituation(entry({ links: [link('grua'), link('aco')] })), { kind: 'ligado', text: 'Ligado · 2 pacotes' });
  assert.deepEqual(serviceSituation(entry({ noPurchase: true })), { kind: 'nao_precisa', text: 'Não precisa de compra' });
  assert.deepEqual(serviceSituation(entry({ start: undefined })), { kind: 'sem_bloco', text: 'sem bloco lançado' });
  assert.deepEqual(serviceSituation(entry({ started: true })), { kind: 'iniciado', text: 'serviço iniciado' });
  assert.deepEqual(serviceSituation(entry({ started: true, links: [link('grua')] })), {
    kind: 'iniciado',
    text: 'Ligado · serviço iniciado',
  });
  // "Sem pacote" da obra: com bloco lançado, sem pacote e sem a marca.
  assert.equal(
    countUnlinked([
      entry(),
      entry({ links: [link('grua')] }),
      entry({ noPurchase: true }),
      entry({ start: undefined }),
      entry({ started: true }),
    ]),
    2,
  );
});
