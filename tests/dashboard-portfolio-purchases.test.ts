import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PurchaseRow, PurchasesPortfolioResponse } from '../src/domain/purchases';
import {
  PRINT_PACKAGE_ROWS,
  PRINT_PURCHASE_ROWS,
  purchasesAside,
  purchasesPrintView,
  PurchasesSheet,
} from '../src/modules/dashboard/portfolio/purchases-print';

// Folha "Compras previstas" do PDF do Dashboard geral (central de compras, fase 1, 09/12/2026, regra 14 do modelo).
const TODAY = '2026-12-09';

const row = (over: Partial<PurchaseRow> & Pick<PurchaseRow, 'key' | 'status'>): PurchaseRow => ({
  workId: 'tau',
  workCode: 'TAU',
  workName: 'Tauá',
  serviceId: 's1',
  serviceName: 'Estrutura: torre',
  packageId: 'aco',
  packageName: 'Aço CA-50',
  tag: 'mat',
  leadTimeDays: 10,
  leadTimeOverridden: false,
  start: '2027-02-01',
  dueDate: '2027-01-29',
  startBy: '2027-01-15',
  started: false,
  ...over,
});
const card = (status: 'todo' | 'doing' | 'paused' | 'done', matchedBy: 'package' | 'tag' = 'package') => ({
  id: `c-${status}`,
  title: 'Comprar',
  status,
  responsibleId: 'u1',
  responsibleName: 'Carla M.',
  dueDate: '2027-01-29',
  leadTimeDays: 10,
  matchedBy,
});
/** 14 compras visíveis (a lista do PDF corta em 12), mais uma concluída e um serviço iniciado. A grua aparece em duas obras. */
const ROWS: PurchaseRow[] = [
  row({ key: 'tau:s1:aco', status: 'atrasada', startBy: '2026-11-30', start: '2026-12-14', dueDate: '2026-12-11' }),
  row({
    key: 'tau:s2:grua',
    status: 'urgente',
    packageId: 'grua',
    packageName: 'Grua',
    tag: 'eqp',
    startBy: '2026-12-20',
    leadTimeDays: 60,
    leadTimeOverridden: true,
  }),
  row({
    key: 'brz:s2:grua',
    status: 'proximos',
    workId: 'brz',
    workCode: 'BRZ',
    workName: 'Brizz',
    packageId: 'grua',
    packageName: 'Grua',
    tag: 'eqp',
    startBy: '2027-02-10',
    card: card('doing'),
  }),
  row({ key: 'tau:s3:aco', status: 'andamento', card: card('paused') }),
  row({
    key: 'tau:s4:aco',
    status: 'programada',
    serviceName: 'Alvenaria',
    start: '2027-09-01',
    startBy: '2027-08-10',
    card: card('todo', 'tag'),
  }),
  ...Array.from({ length: 9 }, (_, index) =>
    row({
      key: `tau:x${index}:aco`,
      status: 'programada',
      serviceName: `Serviço ${index + 1}`,
      start: '2027-10-01',
      startBy: '2027-09-10',
    }),
  ),
  row({ key: 'tau:s5:aco', status: 'concluida', card: card('done') }),
  row({ key: 'tau:s6:aco', status: 'iniciado', started: true }),
];
const response = (rows: PurchaseRow[] = ROWS): PurchasesPortfolioResponse => ({
  available: true,
  today: TODAY,
  works: [
    { workId: 'tau', code: 'TAU', name: 'Tauá', lobAvailable: true, servicesTotal: 20, servicesUnlinked: 4, canCreateCards: true },
    { workId: 'brz', code: 'BRZ', name: 'Brizz', lobAvailable: true, servicesTotal: 9, servicesUnlinked: 0, canCreateCards: true },
    { workId: 'bio', code: 'BIO', name: 'Bioma', lobAvailable: false, servicesTotal: 0, servicesUnlinked: 0, canCreateCards: true },
    { workId: 'son', code: 'SON', name: 'Sonatta', lobAvailable: false, servicesTotal: 0, servicesUnlinked: 0, canCreateCards: true },
  ],
  packages: [],
  rows,
  people: {},
  canEdit: true,
  failedWorks: ['son'],
});

test('a folha: os quatro números, a lista visível limitada com "e mais N", o bloco "Por pacote" e as obras fora', () => {
  const view = purchasesPrintView(response())!;
  assert.equal(view.today, TODAY);
  assert.equal(view.horizon, '2027-12-09');
  // Concluída e serviço iniciado ficam fora da lista e dos cartões (regra 8); as 9 "programadas" de outubro de 2027 entram nos 12 meses.
  assert.deepEqual(view.summary, { planned: 14, late: 1, urgent: 1, withoutCard: 11, done: 1, started: 1 });
  assert.equal(view.visibleTotal, 14);
  assert.equal(view.rows.length, PRINT_PURCHASE_ROWS);
  assert.equal(view.more, 2);
  assert.equal(view.rows[0].key, 'tau:s1:aco', 'a ordem da rota (por começar até) é mantida');
  // "Por pacote" (regra 13): só a grua está em mais de uma obra.
  assert.deepEqual(
    view.packages.map(group => [group.packageName, group.works.map(work => work.workCode), group.planned, group.late, group.withoutCard]),
    [['Grua', ['BRZ', 'TAU'], 2, 0, 1]],
  );
  assert.equal(view.packagesMore, 0);
  assert.equal(view.worksWithPurchases, 2);
  assert.equal(view.worksTotal, 4);
  assert.deepEqual(view.withoutLob, ['Bioma']);
  assert.deepEqual(view.failed, ['Sonatta']);
  assert.equal(purchasesAside(view), '2 de 4 obras com compra prevista · retrato de hoje, 09/12/2026');
  // Limites menores cortam mais; sem a migração não há folha.
  const small = purchasesPrintView(response(), { rows: 3, packages: 0 })!;
  assert.equal(small.rows.length, 3);
  assert.equal(small.more, 11);
  assert.equal(small.packagesMore, 1);
  assert.equal(PRINT_PACKAGE_ROWS, 5);
  assert.equal(purchasesPrintView({ available: false, message: 'Aplique a migração 0071.' }), undefined);
});

test('no papel: cartões, colunas da lista, status com cor e texto, card ou "sem card", lead time em d.u. e "E mais"', () => {
  const view = purchasesPrintView(response())!;
  const html = renderToStaticMarkup(createElement(PurchasesSheet, { view }));
  for (const label of ['Compras previstas · 12 meses', 'Atrasadas', 'Urgentes', 'Sem card']) assert.ok(html.includes(label), label);
  assert.match(html, /<div class="v t-bad">1<\/div>/);
  assert.match(html, /<div class="v t-warn">11<\/div>/);
  assert.match(html, /<div class="v">14<\/div>/);
  for (const column of ['Começar até', 'Status', 'Obra', 'Pacote', 'Serviço', 'Lead time', 'Card', 'Responsável'])
    assert.ok(html.includes(`>${column}</th>`), column);
  assert.match(html, /<b class="t-bad">30\/11<\/b>/);
  assert.match(html, /<span class="t-bad">Atrasada<\/span>/);
  assert.match(html, /<span class="t-warn">Urgente<\/span>/);
  assert.match(html, /<span class="t-good">Em andamento<\/span>/);
  assert.match(html, /Próximos 90 dias/);
  assert.match(html, /60 d\.u\.\*/, 'lead time próprio da ligação marcado com *');
  assert.match(html, /10 d\.u\.</);
  assert.match(html, /<span class="t-mut">sem card<\/span>/);
  assert.match(html, /Pausado/);
  assert.match(html, /A fazer<span class="t-mut"> · sem pacote<\/span>/, 'card antigo casado pela etiqueta');
  assert.match(html, /Carla M\./);
  assert.match(html, /E mais 2 compras previstas \(14 no total\) na aba Compras do Dashboard geral\./);
  assert.match(html, /Por pacote · com compra prevista em mais de uma obra/);
  assert.match(html, /BRZ · TAU/);
  assert.match(html, /Bioma sem Linha de Balanço · leitura falhou em Sonatta\./);
  assert.match(html, /Fora da lista: 1 concluída e 1 serviço já iniciado\./);
  // Sem compra visível, a lista diz o que fazer e o bloco "Por pacote" fica vazio.
  const none = renderToStaticMarkup(createElement(PurchasesSheet, { view: purchasesPrintView(response([ROWS.at(-1)!]))! }));
  assert.match(none, /Nenhuma compra prevista: ligue os serviços/);
  assert.match(none, /Nenhum pacote com compra prevista em mais de uma obra/);
});
