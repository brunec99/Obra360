import test from 'node:test';
import assert from 'node:assert/strict';
import type { PurchasePackage, ServicePackagesEntry } from '../src/domain/purchases';
import {
  addablePackages,
  leadTimeCommand,
  linkCommand,
  noPurchaseCommand,
  servicePackageLines,
  suggestionLabel,
  unlinkCommand,
} from '../src/modules/longo-prazo/lob/service-packages-model';

/** Seção "Pacotes de compra" do painel do bloco da Linha de Balanço (09/12/2026, central de compras). Dezembro
 * de 2026: dia 7 é segunda; 12 e 13, 19 e 20 são fim de semana. */
const TODAY = '2026-12-09';

const pkg = (id: string, over: Partial<PurchasePackage> = {}): PurchasePackage => ({
  id,
  name: id,
  tag: 'mat',
  leadTimeDays: 10,
  keywords: '',
  active: true,
  orderIndex: 0,
  createdBy: 'ana',
  createdAt: '2026-12-01T12:00:00.000Z',
  updatedBy: 'ana',
  updatedAt: '2026-12-01T12:00:00.000Z',
  ...over,
});
const PACKAGES = [
  pkg('pk-grua', { name: 'Grua / cremalheira', tag: 'eqp', leadTimeDays: 60 }),
  pkg('pk-concreto', { name: 'Concreto usinado', leadTimeDays: 20 }),
  pkg('pk-aco', { name: 'Aço CA-50', leadTimeDays: 25 }),
  pkg('pk-velho', { name: 'Pacote inativo', active: false }),
];
const link = (packageId: string, leadTimeDays?: number) => ({
  id: `l-${packageId}`,
  workId: 'w1',
  serviceId: 's1',
  packageId,
  ...(leadTimeDays === undefined ? {} : { leadTimeDays }),
  createdBy: 'ana',
  createdAt: '2026-12-01T12:00:00.000Z',
});
const entry = (over: Partial<ServicePackagesEntry> = {}): ServicePackagesEntry => ({
  id: 's1',
  name: 'Estrutura: torre',
  start: '2026-12-21',
  started: false,
  noPurchase: false,
  links: [link('pk-grua', 5), link('pk-concreto'), link('pk-sumiu', 3)],
  suggestions: [],
  ...over,
});

test('linhas dos pacotes ligados: lead em vigor, entrega e "começar até" pela conta do quadro', () => {
  const lines = servicePackageLines(entry(), PACKAGES, undefined, TODAY);
  assert.deepEqual(
    lines.map(l => [l.packageId, l.name, l.tag, l.leadTimeDays, l.overridden, l.missing]),
    [
      ['pk-grua', 'Grua / cremalheira', 'eqp', 5, true, false],
      ['pk-concreto', 'Concreto usinado', 'mat', 20, false, false],
      ['pk-sumiu', 'pacote excluído', 'mat', 3, false, true],
    ],
  );
  // Início segunda 21/12: entrega na sexta 18/12; 5 dias úteis antes é 11/12 (ainda não passou em 09/12).
  assert.equal(lines[0].dueDate, '2026-12-18');
  assert.equal(lines[0].startBy, '2026-12-11');
  assert.equal(lines[0].late, false);
  // 20 dias úteis antes de 18/12 já passou: atrasada.
  assert.equal(lines[1].startBy, '2026-11-20');
  assert.equal(lines[1].late, true);
  // Serviço iniciado não é atraso de compra.
  assert.equal(servicePackageLines(entry({ started: true }), PACKAGES, undefined, TODAY)[1].late, false);
  // Sem bloco lançado não há data.
  const noStart = servicePackageLines(entry({ start: undefined }), PACKAGES, undefined, TODAY)[0];
  assert.equal(noStart.startBy, undefined);
  assert.equal(noStart.late, false);
  // O calendário da obra entra na conta: com sábado trabalhado, a véspera útil de segunda 21/12 é o sábado 19/12;
  // com 18/12 (sexta) de feriado, 1 dia útil antes cai na quinta 17/12.
  const calendar = { weekdays: [1, 2, 3, 4, 5, 6], holidays: ['2026-12-18'] };
  const withCalendar = servicePackageLines(entry({ links: [link('pk-concreto', 1)] }), PACKAGES, calendar, TODAY)[0];
  assert.equal(withCalendar.dueDate, '2026-12-19');
  assert.equal(withCalendar.startBy, '2026-12-17');
});

test('sugestão: texto pelo motivo; "Ligar outro": só ativos ainda não ligados, pelo nome', () => {
  assert.equal(suggestionLabel({ packageId: 'x', reason: 'name' }), 'Sugerido pelo nome');
  assert.equal(suggestionLabel({ packageId: 'x', reason: 'elsewhere', workLabel: 'BLT' }), 'Sugerido: igual na BLT');
  assert.equal(suggestionLabel({ packageId: 'x', reason: 'elsewhere' }), 'Sugerido: igual na outra obra');
  assert.deepEqual(
    addablePackages(PACKAGES, entry()).map(p => p.id),
    ['pk-aco'],
  );
  assert.deepEqual(
    addablePackages(PACKAGES, entry({ links: [] })).map(p => p.id),
    ['pk-aco', 'pk-concreto', 'pk-grua'],
  );
});

test('comandos: a lista inteira do serviço vai a cada gravação', () => {
  const e = entry();
  assert.deepEqual(linkCommand(e, 'pk-aco'), {
    serviceId: 's1',
    packages: [
      { packageId: 'pk-grua', leadTimeDays: 5 },
      { packageId: 'pk-concreto' },
      { packageId: 'pk-sumiu', leadTimeDays: 3 },
      { packageId: 'pk-aco' },
    ],
    noPurchase: false,
  });
  assert.deepEqual(linkCommand(e, 'pk-aco', 30).packages.at(-1), { packageId: 'pk-aco', leadTimeDays: 30 });
  // Ligar de novo o mesmo pacote não duplica.
  assert.equal(linkCommand(e, 'pk-grua').packages.filter(p => p.packageId === 'pk-grua').length, 1);
  assert.deepEqual(
    unlinkCommand(e, 'pk-concreto').packages.map(p => p.packageId),
    ['pk-grua', 'pk-sumiu'],
  );
  assert.deepEqual(leadTimeCommand(e, 'pk-concreto', 12).packages[1], { packageId: 'pk-concreto', leadTimeDays: 12 });
  // `null` volta ao padrão do pacote (a ligação fica sem lead próprio).
  assert.deepEqual(leadTimeCommand(e, 'pk-grua', null).packages[0], { packageId: 'pk-grua' });
  assert.deepEqual(noPurchaseCommand(e, true), { serviceId: 's1', packages: [], noPurchase: true });
  assert.deepEqual(noPurchaseCommand(e, false), { serviceId: 's1', packages: [], noPurchase: false });
});
