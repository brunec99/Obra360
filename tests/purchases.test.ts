import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePurchaseRows,
  firstBlocks,
  horizonEnd,
  isHiddenPurchaseStatus,
  matchPurchaseCard,
  normalizePackageInput,
  normalizeServicePackagesCommand,
  packageKeywords,
  purchaseCardTitle,
  purchaseDates,
  purchasesByPackage,
  purchaseStatus,
  suggestPackages,
  summarizePurchases,
  type PurchasePackage,
  type PurchaseWorkInput,
} from '../src/domain/purchases';
import type { PendingCard } from '../src/domain/pending-board';

// Central de compras, fase 1 (09/12/2026). Dezembro de 2026: dia 7 é segunda; 12 e 13 são fim de semana.
const TODAY = '2026-12-08';

const pkg = (id: string, over: Partial<PurchasePackage> = {}): PurchasePackage => ({
  id,
  name: id,
  tag: 'mat',
  leadTimeDays: 10,
  keywords: '',
  active: true,
  orderIndex: 1,
  createdBy: 'u1',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedBy: 'u1',
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...over,
});
const card = (id: string, over: Partial<PendingCard> = {}): PendingCard => ({
  id,
  workId: 'w1',
  title: `Card ${id}`,
  tag: 'mat',
  status: 'todo',
  origin: 'longo_prazo',
  sourceId: 's1',
  dueDate: '2026-12-11',
  leadTimeDays: 5,
  responsibleId: 'u-carla',
  orderIndex: 1,
  createdBy: 'u1',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...over,
});
const link = (serviceId: string, packageId: string, leadTimeDays?: number) => ({
  id: `${serviceId}-${packageId}`,
  workId: 'w1',
  serviceId,
  packageId,
  ...(leadTimeDays === undefined ? {} : { leadTimeDays }),
  createdBy: 'u1',
  createdAt: '2026-12-01T10:00:00.000Z',
});
const work = (over: Partial<PurchaseWorkInput> = {}): PurchaseWorkInput => ({
  workId: 'w1',
  code: 'TAU',
  name: 'Tauá',
  services: [{ id: 's1', name: 'Estrutura: torre', noPurchase: false }],
  activities: [{ serviceId: 's1', start: '2026-12-14' }],
  links: [link('s1', 'aco')],
  cards: [],
  people: [{ id: 'u-carla', name: 'Carla M.' }],
  ...over,
});
const PACKAGES = [pkg('aco', { name: 'Aço CA-50', leadTimeDays: 5 }), pkg('grua', { name: 'Grua', tag: 'eqp', leadTimeDays: 60 })];

test('datas: entrega é a véspera útil do início e começar até desconta o lead time em dias úteis, no calendário da obra', () => {
  // Segunda 14/12 → entrega sexta 11/12; 5 dias úteis antes → sexta 04/12.
  assert.deepEqual(purchaseDates('2026-12-14', 5), { dueDate: '2026-12-11', startBy: '2026-12-04' });
  // Início no sábado: a entrega é a sexta anterior.
  assert.deepEqual(purchaseDates('2026-12-12', 0), { dueDate: '2026-12-11', startBy: '2026-12-11' });
  // Feriado da obra na sexta 11/12: a entrega recua para quinta 10/12 e o lead time pula o feriado.
  const calendar = { weekdays: [1, 2, 3, 4, 5], holidays: ['2026-12-11'] };
  assert.deepEqual(purchaseDates('2026-12-14', 5, calendar), { dueDate: '2026-12-10', startBy: '2026-12-03' });
  // Obra que trabalha aos sábados: o sábado conta.
  assert.deepEqual(purchaseDates('2026-12-14', 1, { weekdays: [1, 2, 3, 4, 5, 6], holidays: [] }), {
    dueDate: '2026-12-12',
    startBy: '2026-12-11',
  });
});

test('primeiro bloco: o menor início do serviço e se ele já começou', () => {
  const first = firstBlocks([
    { serviceId: 's1', start: '2026-12-21' },
    { serviceId: 's1', start: '2026-12-14', actualStart: '2026-12-14' },
    { serviceId: 's2', start: '2027-01-04' },
  ]);
  assert.deepEqual(first.get('s1'), { start: '2026-12-14', started: true });
  assert.deepEqual(first.get('s2'), { start: '2027-01-04', started: false });
});

test('status: atrasada, urgente (30 dias), próximos 90, programada, em andamento, concluída e serviço iniciado', () => {
  const row = (startBy: string, dueDate = '2027-06-01', started = false) => ({ startBy, dueDate, started });
  assert.equal(purchaseStatus(row('2026-12-07'), undefined, TODAY), 'atrasada');
  assert.equal(purchaseStatus(row('2026-12-08'), undefined, TODAY), 'urgente', 'hoje ainda não passou');
  assert.equal(purchaseStatus(row('2027-01-07'), undefined, TODAY), 'urgente', '30 dias corridos');
  assert.equal(purchaseStatus(row('2027-01-08'), undefined, TODAY), 'proximos');
  assert.equal(purchaseStatus(row('2027-03-08'), undefined, TODAY), 'proximos', '90 dias corridos');
  assert.equal(purchaseStatus(row('2027-03-09'), undefined, TODAY), 'programada');
  // Card em A fazer conta como sem card para o prazo de começar.
  assert.equal(purchaseStatus(row('2026-12-07'), { status: 'todo' }, TODAY), 'atrasada');
  // Fazendo ou Pausado: em andamento, salvo entrega vencida.
  assert.equal(purchaseStatus(row('2026-11-01', '2027-01-15'), { status: 'doing' }, TODAY), 'andamento');
  assert.equal(purchaseStatus(row('2026-11-01', '2027-01-15'), { status: 'paused' }, TODAY), 'andamento');
  assert.equal(purchaseStatus(row('2026-11-01', '2026-12-07'), { status: 'doing' }, TODAY), 'atrasada');
  assert.equal(purchaseStatus(row('2026-11-01', '2026-12-07'), { status: 'done' }, TODAY), 'concluida');
  // Cancelado não conta: volta à conta sem card.
  assert.equal(purchaseStatus(row('2027-01-20'), { status: 'cancelled' }, TODAY), 'proximos');
  assert.equal(purchaseStatus(row('2026-11-01', '2026-12-07', true), { status: 'todo' }, TODAY), 'iniciado');
  assert.ok(isHiddenPurchaseStatus('concluida') && isHiddenPurchaseStatus('iniciado') && !isHiddenPurchaseStatus('atrasada'));
});

test('card da compra: pelo pacote; card antigo sem pacote casa pela etiqueta só quando é o único; cancelado não conta', () => {
  const cards = [
    card('c-aco', { packageId: 'aco' }),
    card('c-velho'),
    card('c-cancelado', { status: 'cancelled' }),
    card('c-outro-servico', { sourceId: 's2' }),
    card('c-eqp', { tag: 'eqp' }),
  ];
  assert.deepEqual(matchPurchaseCard(cards, 's1', 'aco', 'mat')?.card.id, 'c-aco');
  assert.equal(matchPurchaseCard(cards, 's1', 'aco', 'mat')?.matchedBy, 'package');
  // Outro pacote MAT do mesmo serviço: o único card MAT sem pacote serve.
  assert.deepEqual(matchPurchaseCard(cards, 's1', 'blocos', 'mat'), { card: cards[1], matchedBy: 'tag' });
  assert.deepEqual(matchPurchaseCard(cards, 's1', 'grua', 'eqp'), { card: cards[4], matchedBy: 'tag' });
  // Dois cards MAT sem pacote: ambíguo, nenhum casa.
  assert.equal(matchPurchaseCard([...cards, card('c-velho-2')], 's1', 'blocos', 'mat'), undefined);
  // Entre dois com o pacote, o aberto vem antes do concluído.
  const dois = [
    card('done', { packageId: 'aco', status: 'done', createdAt: '2026-12-05T10:00:00.000Z' }),
    card('open', { packageId: 'aco' }),
  ];
  assert.equal(matchPurchaseCard(dois, 's1', 'aco', 'mat')?.card.id, 'open');
  assert.equal(matchPurchaseCard([card('x', { origin: 'manual', sourceId: undefined, packageId: 'aco' })], 's1', 'aco', 'mat'), undefined);
});

test('compras previstas: uma por ligação com bloco lançado, ordenadas por começar até, com o card e o responsável', () => {
  const rows = computePurchaseRows(
    [
      work({
        services: [
          { id: 's1', name: 'Estrutura: torre', noPurchase: false },
          { id: 's2', name: 'Alvenaria', noPurchase: false },
          { id: 's3', name: 'Sem bloco', noPurchase: false },
        ],
        activities: [
          { serviceId: 's1', start: '2026-12-14' },
          { serviceId: 's2', start: '2027-03-01' },
        ],
        links: [link('s1', 'aco'), link('s1', 'grua', 40), link('s2', 'aco'), link('s3', 'aco'), link('s2', 'inexistente')],
        cards: [card('c1', { packageId: 'aco', status: 'doing', responsibleId: 'u-carla' })],
      }),
    ],
    PACKAGES,
    TODAY,
  );
  assert.deepEqual(
    rows.map(r => [r.key, r.startBy, r.status, r.leadTimeDays, r.leadTimeOverridden]),
    [
      ['w1:s1:grua', '2026-10-16', 'atrasada', 40, true],
      ['w1:s1:aco', '2026-12-04', 'andamento', 5, false],
      ['w1:s2:aco', '2027-02-19', 'proximos', 5, false],
    ],
  );
  const aco = rows.find(r => r.key === 'w1:s1:aco')!;
  assert.deepEqual(
    [aco.dueDate, aco.start, aco.workCode, aco.packageName, aco.tag],
    ['2026-12-11', '2026-12-14', 'TAU', 'Aço CA-50', 'mat'],
  );
  assert.deepEqual(aco.card && [aco.card.id, aco.card.responsibleName, aco.card.matchedBy], ['c1', 'Carla M.', 'package']);
  assert.equal(rows.find(r => r.key === 'w1:s1:grua')!.card, undefined);
  // Serviço já iniciado some da conta principal; pacote inativo continua valendo onde está ligado.
  const started = computePurchaseRows(
    [work({ activities: [{ serviceId: 's1', start: '2026-12-01', actualStart: '2026-12-01' }] })],
    [pkg('aco', { active: false })],
    TODAY,
  );
  assert.equal(started[0].status, 'iniciado');
});

test('cartões: previstas em 12 meses sem as escondidas, atrasadas, urgentes e sem card; rodapé com concluídas e iniciadas', () => {
  const rows = computePurchaseRows(
    [
      work({
        services: [
          { id: 's1', name: 'A', noPurchase: false },
          { id: 's2', name: 'B', noPurchase: false },
          { id: 's3', name: 'C', noPurchase: false },
          { id: 's4', name: 'D', noPurchase: false },
          { id: 's5', name: 'E', noPurchase: false },
        ],
        activities: [
          { serviceId: 's1', start: '2026-12-10' }, // atrasada, sem card
          { serviceId: 's2', start: '2026-12-28' }, // urgente, sem card
          { serviceId: 's3', start: '2028-06-01' }, // programada, fora dos 12 meses
          { serviceId: 's4', start: '2027-02-01' }, // concluída
          { serviceId: 's5', start: '2026-12-01', actualStart: '2026-12-01' }, // iniciada
        ],
        links: [link('s1', 'aco'), link('s2', 'aco'), link('s3', 'aco'), link('s4', 'aco'), link('s5', 'aco')],
        cards: [card('done', { sourceId: 's4', packageId: 'aco', status: 'done' })],
      }),
    ],
    PACKAGES,
    TODAY,
  );
  assert.deepEqual(summarizePurchases(rows, TODAY), { planned: 2, late: 1, urgent: 1, withoutCard: 3, done: 1, started: 1 });
  assert.equal(horizonEnd(TODAY), '2027-12-08');
  assert.equal(horizonEnd('2026-01-31'), '2027-01-31');
});

test('por pacote: só pacotes com compra prevista em mais de uma obra nos próximos 12 meses', () => {
  const rows = computePurchaseRows(
    [
      work({ workId: 'w1', code: 'TAU', links: [link('s1', 'aco'), link('s1', 'grua')] }),
      work({
        workId: 'w2',
        code: 'ATM',
        name: 'Atmos',
        activities: [{ serviceId: 's1', start: '2027-02-01' }],
        links: [{ ...link('s1', 'aco'), workId: 'w2' }],
        cards: [card('c', { workId: 'w2', packageId: 'aco' })],
      }),
      work({
        workId: 'w3',
        code: 'BLT',
        name: 'Blentt',
        activities: [{ serviceId: 's1', start: '2028-06-01' }],
        links: [{ ...link('s1', 'grua'), workId: 'w3' }],
      }),
    ],
    PACKAGES,
    TODAY,
  );
  const groups = purchasesByPackage(rows, TODAY);
  assert.deepEqual(
    groups.map(g => [g.packageId, g.works.map(w => w.workCode), g.nextStartBy, g.planned, g.late, g.withoutCard]),
    [['aco', ['ATM', 'TAU'], '2026-12-04', 2, 1, 1]],
  );
});

test('sugestão: pelas palavras do pacote e por serviço de mesmo nome em outra obra; nunca pacote inativo nem já ligado', () => {
  const packages = [
    pkg('concreto', { name: 'Concreto usinado', keywords: 'concreto, usinado, de' }),
    pkg('aco', { name: 'Aço CA-50', keywords: 'aço, armação' }),
    pkg('grua', { name: 'Grua', tag: 'eqp', keywords: 'torre' }),
    pkg('inativo', { name: 'Inativo', keywords: 'estrutura', active: false }),
  ];
  assert.deepEqual(packageKeywords('aço, Armação;  de \n Concreto'), ['aco', 'armacao', 'concreto']);
  const elsewhere = [
    { serviceName: 'Estrutura: concreto da torre', packageId: 'aco', workLabel: 'ATM' },
    { serviceName: 'estrutura: CONCRETO da torre', packageId: 'grua', workLabel: 'BLT' },
    { serviceName: 'Outro serviço', packageId: 'concreto', workLabel: 'MZN' },
  ];
  assert.deepEqual(suggestPackages('Estrutura: concreto da torre', packages, elsewhere), [
    { packageId: 'aco', reason: 'elsewhere', workLabel: 'ATM' },
    { packageId: 'grua', reason: 'elsewhere', workLabel: 'BLT' },
    { packageId: 'concreto', reason: 'name' },
  ]);
  // Acento e maiúsculas não contam; palavra curta ("de") não sugere; pacote já ligado sai.
  assert.deepEqual(suggestPackages('ARMAÇÃO de pilares', packages, [], ['grua']), [{ packageId: 'aco', reason: 'name' }]);
  assert.deepEqual(suggestPackages('Pintura de fachada', packages, []), []);
});

test('cadastro do pacote: nome, etiqueta, lead time em dias úteis, palavras e ativo', () => {
  assert.deepEqual(normalizePackageInput({ name: '  Aço  CA-50 ', tag: 'mat', leadTimeDays: 25, keywords: ' aço,  armação ' }), {
    name: 'Aço CA-50',
    tag: 'mat',
    leadTimeDays: 25,
    keywords: 'aço, armação',
    active: true,
  });
  assert.equal(normalizePackageInput({ name: 'Grua', tag: 'eqp', leadTimeDays: 0, active: false }).active, false);
  assert.throws(() => normalizePackageInput({ name: '', tag: 'mat', leadTimeDays: 1 }), /Informe o nome/);
  assert.throws(() => normalizePackageInput({ name: 'x', tag: 'mo', leadTimeDays: 1 }), /MAT ou EQP/);
  assert.throws(() => normalizePackageInput({ name: 'x', tag: 'mat', leadTimeDays: -1 }), /0 a 999 dias úteis/);
  assert.throws(() => normalizePackageInput({ name: 'x', tag: 'mat', leadTimeDays: 1.5 }), /0 a 999 dias úteis/);
  assert.throws(() => normalizePackageInput({ name: 'x', tag: 'mat', leadTimeDays: 1, keywords: 7 }), /inválidas/);
  assert.throws(() => normalizePackageInput({ name: 'x'.repeat(121), tag: 'mat', leadTimeDays: 1 }), /passa de 120/);
});

test('ligar serviços: lista de pacotes sem repetição, lead time próprio opcional, "não precisa de compra" só sem pacote', () => {
  assert.deepEqual(
    normalizeServicePackagesCommand({
      serviceId: 's1',
      packages: [{ packageId: 'aco', leadTimeDays: 30 }, { packageId: 'aco' }, { packageId: 'grua', leadTimeDays: null }],
      noPurchase: true,
    }),
    { serviceId: 's1', packages: [{ packageId: 'aco', leadTimeDays: 30 }, { packageId: 'grua' }], noPurchase: false },
  );
  assert.deepEqual(normalizeServicePackagesCommand({ serviceId: 's1', packages: [], noPurchase: true }), {
    serviceId: 's1',
    packages: [],
    noPurchase: true,
  });
  assert.throws(() => normalizeServicePackagesCommand({ serviceId: '', packages: [] }), /Informe o serviço/);
  assert.throws(() => normalizeServicePackagesCommand({ serviceId: 's1', packages: 'x' }), /Lista de pacotes inválida/);
  assert.throws(() => normalizeServicePackagesCommand({ serviceId: 's1', packages: [{ packageId: 'a', leadTimeDays: 1000 }] }), /0 a 999/);
  assert.equal(purchaseCardTitle('Grua / cremalheira', 'Estrutura: torre'), 'Comprar: Grua / cremalheira · Estrutura: torre');
});
