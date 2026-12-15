import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyDailyContent, type DailyReport, type DailySupport } from '../src/domain/daily-report';
import { WILDCARD_CREW_COMPANY, WILDCARD_CREW_KEY } from '../src/domain/sienge-daily-report';
import {
  applyResult,
  brasiliaClock,
  companiesToLink,
  conference,
  crewsChangedNotice,
  dayFromResponse,
  excludedNotice,
  joinNames,
  localDay,
  pendingUnlinked,
  presenceLines,
  putCommand,
  unlinkedAdminLine,
  unlinkedAdminTitle,
  unlinkedEditorText,
  type DiaryDay,
} from '../src/modules/diario/diary-model';

/* Empresa sem ligação com o Sienge na tela do Diário de Obra (14/12/2026, modelo aprovado "sugerir, avisar e
 * confirmar", regras 4 a 13): o coringa na conferência, a caixa de quem fica de fora, a linha da lista de presença, o
 * aviso do topo e o aviso de lista mexida depois do envio. As regras do envio estão em tests/sienge-daily-report*.  */

const WORK = 'obra-1';
const DATE = '2026-12-14';
let counter = 0;
const ids = () => ({ id: `op-${++counter}`, now: '2026-12-14T12:00:00.000Z' });

const support = (over: Partial<DailySupport> = {}): DailySupport => ({
  siengeAccount: 'atr',
  dailyMode: 'type',
  siengeBuildingId: 32,
  siengeConfigured: true,
  eventTypes: [],
  crewTypes: [
    { id: 1, label: 'ATR' },
    { id: 5, label: 'GMO CONSTRUÇÃO' },
    { id: 9, label: 'OUTRAS EMPRESAS' },
  ],
  equipmentTypes: [],
  sites: null,
  supportError: '',
  locals: [],
  companyLinks: [],
  commitments: [],
  siengeUserCode: 'MARIA.EXEMPLO',
  siengeUserMatches: [],
  ...over,
});
const wildcardLink = (crewTypeId = 9) => ({ companyKey: WILDCARD_CREW_KEY, company: WILDCARD_CREW_COMPANY, crewTypeId });
const report = (over: Partial<DailyReport> = {}): DailyReport => ({
  ...emptyDailyContent(),
  id: 'r1',
  workId: WORK,
  date: DATE,
  status: 'draft',
  siengeBuildingId: null,
  siengeId: null,
  sentAt: null,
  sentBy: null,
  lastError: '',
  version: 3,
  createdBy: 'u1',
  createdAt: '2026-12-14T10:00:00.000Z',
  updatedBy: 'u1',
  updatedAt: '2026-12-14T10:00:00.000Z',
  ...over,
});
const crews = [
  { company: 'ATR', role: 'Pedreiro', quantity: 40 },
  { company: 'IMPERMAD', role: 'Impermeabilizador', quantity: 2 },
  { company: 'LIMA', role: 'Servente', quantity: 3 },
  { company: 'GMO', role: 'Armador', quantity: 7 },
];
const day = (over: Partial<DiaryDay> = {}): DiaryDay => ({
  workId: WORK,
  date: DATE,
  today: DATE,
  canEdit: true,
  canAdmin: true,
  report: report(),
  photos: [],
  crews,
  days: [],
  support: support(),
  savedAt: '2026-12-14T09:00:00.000Z',
  ...over,
});

test('textos: nomes em português, hora de Brasília', () => {
  assert.equal(joinNames([]), '');
  assert.equal(joinNames(['IMPERMAD']), 'IMPERMAD');
  assert.equal(joinNames(['IMPERMAD', 'LIMA']), 'IMPERMAD e LIMA');
  assert.equal(joinNames(['A', 'B', 'C']), 'A, B e C');
  assert.equal(brasiliaClock('2026-12-14T12:20:00.000Z'), '09h20');
});

test('conferência: sem coringa, quem não tem ligação não segue e o envio pede "Enviar mesmo assim" (regras 10 e 11)', () => {
  const base = day();
  const data = conference(base, localDay(base, [], 'novo'));
  assert.deepEqual(
    data.companies.map(company => [company.company, company.via]),
    [
      ['ATR', 'name'],
      ['GMO', 'excluded'],
      ['LIMA', 'excluded'],
      ['IMPERMAD', 'excluded'],
    ],
  );
  assert.deepEqual(data.excluded, {
    title: '12 pessoas de 3 empresas não vão ao Sienge',
    detail: '(GMO 7, IMPERMAD 2, LIMA 3). O diário sai com 40 de 52.',
    confirmLabel: 'Enviar mesmo assim, sem estas 12 pessoas',
    key: 'gmo:7|impermad:2|lima:3',
  });
  assert.equal(data.presence, null, 'dia lido antes de 14/12/2026: a linha da lista de presença some');
});

test('conferência: a ligação feita na fila (coringa e "Confirmar") vale na hora, e com coringa ninguém fica de fora', () => {
  const base = day();
  let queue = putCommand([], WORK, DATE, { type: 'link_company', company: WILDCARD_CREW_COMPANY, crewTypeId: 9 }, ids());
  queue = putCommand(queue, WORK, DATE, { type: 'link_company', company: 'GMO', crewTypeId: 5 }, ids());
  const data = conference(base, localDay(base, queue, 'novo'));
  assert.deepEqual(
    data.companies.map(company => [company.company, company.via]),
    [
      ['ATR', 'name'],
      ['GMO', 'link'],
      ['LIMA', 'wildcard'],
      ['IMPERMAD', 'wildcard'],
    ],
  );
  assert.equal(data.excluded, null, 'com coringa não há confirmação a mais');
  assert.equal(data.build.wildcard?.people, 5);
});

test('caixa de quem fica de fora: singular e funções (Dreamis)', () => {
  assert.equal(excludedNotice({ people: 0, names: [] }, 10), null);
  assert.deepEqual(excludedNotice({ people: 1, names: [{ name: 'Pintor', quantity: 1 }] }, 10, true), {
    title: '1 pessoa de 1 função não vai ao Sienge',
    detail: '(Pintor 1). O diário sai com 9 de 10.',
    confirmLabel: 'Enviar mesmo assim, sem esta pessoa',
    key: 'pintor:1',
  });
});

test('lista de presença na conferência: manhã e tarde com a hora, turno sem lista "ainda não enviada" (regra 12)', () => {
  assert.equal(presenceLines(undefined), null);
  assert.deepEqual(presenceLines([{ shift: 'manha', people: 52, updatedAt: '2026-12-14T12:20:00.000Z' }]), [
    'Manhã: 52 pessoas, alterada às 09h20',
    'Tarde: ainda não enviada',
  ]);
  assert.deepEqual(
    presenceLines([
      { shift: 'tarde', people: 1, updatedAt: '2026-12-14T17:23:00.000Z' },
      { shift: 'manha', people: 52, updatedAt: '2026-12-14T12:20:00.000Z' },
    ]),
    ['Manhã: 52 pessoas, alterada às 09h20', 'Tarde: 1 pessoa, alterada às 14h23'],
  );
  const base = day({ presence: [{ shift: 'manha', people: 52, updatedAt: '2026-12-14T12:20:00.000Z' }] });
  assert.deepEqual(conference(base, localDay(base, [], 'novo')).presence, [
    'Manhã: 52 pessoas, alterada às 09h20',
    'Tarde: ainda não enviada',
  ]);
});

test('painel de ligações: entram as empresas sem ligação dos 30 dias, nunca o coringa (regra 5)', () => {
  const unlinked = [
    { key: 'lls', name: 'LLS', since: '2026-12-02', lastDay: '2026-12-12', personDays: 30 },
    { key: 'gmo', name: 'GMO', since: '2026-12-02', lastDay: '2026-12-14', personDays: 70 },
    { key: 'atr', name: 'ATR', since: '2026-12-02', lastDay: '2026-12-14', personDays: 70 },
    { key: WILDCARD_CREW_KEY, name: WILDCARD_CREW_COMPANY, since: '2026-12-02', lastDay: '2026-12-14', personDays: 1 },
  ];
  assert.deepEqual(companiesToLink(crews, support().crewTypes), ['GMO', 'IMPERMAD', 'LIMA']);
  assert.deepEqual(companiesToLink(crews, support().crewTypes, 'type', unlinked), ['GMO', 'IMPERMAD', 'LIMA', 'LLS']);
  assert.deepEqual(companiesToLink([{ company: WILDCARD_CREW_COMPANY, role: 'Servente', quantity: 1 }], support().crewTypes), []);
});

test('aviso do topo: tira o que já foi ligado no aparelho e mantém a ligação inválida; o coringa não é ligação (regras 6 a 8)', () => {
  const unlinked = [
    { key: 'gmo', name: 'GMO', since: '2026-12-02', lastDay: '2026-12-14', personDays: 70 },
    { key: 'impermad', name: 'IMPERMAD', since: '2026-12-05', lastDay: '2026-12-14', personDays: 1 },
    { key: 'lima', name: 'LIMA', since: '2026-12-08', lastDay: '2026-12-14', personDays: 9 },
  ];
  const links = [wildcardLink(), { companyKey: 'gmo', company: 'GMO', crewTypeId: 5 }];
  assert.deepEqual(
    pendingUnlinked(unlinked, support({ companyLinks: links })).map(item => item.name),
    ['IMPERMAD', 'LIMA'],
  );
  assert.deepEqual(pendingUnlinked(undefined, support()), []);
  // Na Dreamis, a ligação a um insumo que saiu do orçamento continua pedindo ligação nova.
  const resource = support({ dailyMode: 'resource', companyLinks: [{ companyKey: 'gmo', company: 'GMO', crewTypeId: 77 }] });
  assert.deepEqual(
    pendingUnlinked(unlinked.slice(0, 1), resource).map(item => item.name),
    ['GMO'],
  );

  assert.equal(unlinkedAdminTitle('Blentt', 2, true), 'Blentt · 2 empresas da lista de presença vão ao Sienge no coringa');
  assert.equal(unlinkedAdminTitle('Blentt', 1, false), 'Blentt · 1 empresa da lista de presença não vai ao Sienge');
  assert.equal(unlinkedAdminTitle('Tauá', 3, false, true), 'Tauá · 3 funções da lista de presença não vão ao Sienge');
  assert.equal(unlinkedAdminLine(unlinked[0]), ': na lista desde 02/12, 70 pessoas·dia.');
  assert.equal(unlinkedAdminLine(unlinked[1]), ': na lista desde 05/12, 1 pessoa·dia.');

  assert.equal(
    unlinkedEditorText(['IMPERMAD', 'LIMA'], 'OUTRAS EMPRESAS'),
    'IMPERMAD e LIMA vão ao Sienge no coringa (OUTRAS EMPRESAS) até o administrador ligar. Ele já foi avisado.',
  );
  assert.equal(
    unlinkedEditorText(['IMPERMAD', 'LIMA'], null),
    'IMPERMAD e LIMA ainda não têm tipo de equipe no Sienge: a mão de obra delas não segue. O administrador já foi avisado.',
  );
  assert.equal(
    unlinkedEditorText(['Pintor'], null, true),
    'Pintor ainda não tem insumo de mão de obra no Sienge: a mão de obra dela não segue. O administrador já foi avisado.',
  );
});

test('lista mexida depois do envio: diz a diferença, nunca reenvia (regra 13)', () => {
  const sent = report({ status: 'sent', siengeId: 120, sentAt: '2026-12-14T15:02:00.000Z' });
  const current = [
    { name: 'ATR', quantity: 40 },
    { name: 'LIMA', quantity: 5 },
  ];
  const snapshot = [
    { name: 'ATR', quantity: 40, id: 1, via: 'name' as const },
    { name: 'LIMA', quantity: 3, id: 9, via: 'wildcard' as const },
  ];
  const tail =
    ' No Sienge está como no envio. Para corrigir, o administrador exclui o diário no Sienge e ele volta a rascunho para reenviar.';
  // Rascunho, lista sem mudança depois do envio ou sem a hora da mudança: nada.
  assert.equal(crewsChangedNotice({ report: report(), crewsChangedAt: '2026-12-14T18:00:00.000Z' }, current), null);
  assert.equal(crewsChangedNotice({ report: sent, crewsChangedAt: '2026-12-14T14:00:00.000Z' }, current), null);
  assert.equal(crewsChangedNotice({ report: sent }, current), null);
  assert.equal(
    crewsChangedNotice({ report: sent, sentCrews: snapshot, crewsChangedAt: '2026-12-14T17:40:00.000Z' }, current),
    `A lista de presença mudou depois do envio. Enviado às 12h02; a lista foi mexida às 14h40 e tem 2 pessoas a mais.${tail}`,
  );
  assert.equal(
    crewsChangedNotice({ report: sent, sentCrews: snapshot, crewsChangedAt: '2026-12-14T17:40:00.000Z' }, [{ name: 'ATR', quantity: 42 }]),
    `A lista de presença mudou depois do envio. Enviado às 12h02; a lista foi mexida às 14h40 e tem 1 pessoa a menos.${tail}`,
  );
  assert.equal(
    crewsChangedNotice({ report: sent, sentCrews: snapshot, crewsChangedAt: '2026-12-14T17:40:00.000Z' }, [
      { name: 'ATR', quantity: 41 },
      { name: 'LIMA', quantity: 2 },
    ]),
    `A lista de presença mudou depois do envio. Enviado às 12h02; a lista foi mexida às 14h40 e mudou de composição.${tail}`,
  );
  // Salva de novo sem mudar quem vai: não é aviso.
  assert.equal(
    crewsChangedNotice({ report: sent, sentCrews: snapshot, crewsChangedAt: '2026-12-14T17:40:00.000Z' }, [
      { name: 'lima', quantity: 3 },
      { name: 'ATR', quantity: 40 },
    ]),
    null,
  );
  // Enviado antes da 0077 (sem a foto do envio) e mexido no dia seguinte: sem a conta, com a data.
  assert.equal(
    crewsChangedNotice({ report: sent, sentCrews: null, crewsChangedAt: '2026-12-15T11:10:00.000Z' }, current),
    `A lista de presença mudou depois do envio. Enviado em 14/12 às 12h02; a lista foi mexida em 15/12 às 08h10.${tail}`,
  );
});

test('dia: os campos novos passam da resposta para o aparelho, e o envio novo esquece a foto do envio anterior', () => {
  const base = {
    available: true as const,
    canEdit: true,
    canAdmin: true,
    today: DATE,
    date: DATE,
    report: report(),
    photos: [],
    crews,
    days: [],
    support: support(),
  };
  const old = dayFromResponse(WORK, base, new Date('2026-12-14T12:00:00.000Z'));
  assert.equal('presence' in old || 'unlinked' in old || 'sentCrews' in old || 'crewsChangedAt' in old, false);
  const presence = [{ shift: 'manha' as const, people: 52, updatedAt: '2026-12-14T12:20:00.000Z' }];
  const fresh = dayFromResponse(WORK, { ...base, presence, unlinked: [], sentCrews: null, crewsChangedAt: '2026-12-14T12:20:00.000Z' });
  assert.deepEqual(fresh.presence, presence);
  assert.deepEqual(fresh.unlinked, []);
  assert.equal(fresh.sentCrews, null);
  assert.equal(fresh.crewsChangedAt, '2026-12-14T12:20:00.000Z');

  const snapshot = [{ name: 'ATR', quantity: 40, id: 1, via: 'name' as const }];
  const sent = day({ report: report({ status: 'sent', sentAt: '2026-12-14T15:00:00.000Z' }), sentCrews: snapshot });
  assert.deepEqual(applyResult(sent, { report: sent.report }).sentCrews, snapshot, 'o mesmo envio mantém a foto');
  const reopened = applyResult(sent, { report: report() });
  assert.equal('sentCrews' in reopened, false, 'reaberto (ou enviado de novo): não se sabe até a próxima leitura');
});
