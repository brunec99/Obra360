import test from 'node:test';
import assert from 'node:assert/strict';
import type { DailyCompanyLink, DailyCrew, DailyReport, SiengeOption } from '../src/domain/daily-report';
import { suggestCrewTypes, unlinkedCompanies } from '../src/domain/sienge-crew-match';
import {
  WILDCARD_CREW_COMPANY,
  WILDCARD_CREW_KEY,
  buildSiengeDailyReport,
  excludedConfirmMessage,
  excludedWarning,
  resolveCrewLink,
  resolveCrewRoute,
  wildcardOption,
  type SiengeBuildInput,
} from '../src/domain/sienge-daily-report';

/** Empresa sem ligação com o Sienge (14/12/2026, modelo aprovado: sugerir, avisar e confirmar, com o coringa em último
 * caso). Os nomes são os do Blentt de 14/12/2026 e os tipos de equipe, os do Sienge da ATR naquele dia. */

const TYPES: SiengeOption[] = [
  { id: 1, label: 'ATR' },
  { id: 6, label: 'GESSO MINAS' },
  { id: 7, label: 'ROCHA IMPERMEABILIZAÇÕES' },
  { id: 12, label: 'LF FURAÇÕES' },
  { id: 20, label: 'HOTFLOOR' },
  { id: 25, label: 'ESS PINTURAS' },
  { id: 26, label: 'RC CONTRUÇÕES' },
  { id: 28, label: 'JWS ENGENHARIA' },
  { id: 30, label: 'GMO CONSTRUÇÃO' },
  { id: 31, label: 'CSM COMÉRCIO' },
  { id: 54, label: 'LLS' },
  { id: 55, label: 'ROSA' },
  { id: 90, label: 'OUTRAS EMPRESAS' },
];
const WILDCARD: DailyCompanyLink = { companyKey: WILDCARD_CREW_KEY, company: WILDCARD_CREW_COMPANY, crewTypeId: 90 };

const report = (over: Partial<DailyReport> = {}): DailyReport => ({
  id: 'r-1',
  workId: 'blt',
  date: '2026-12-14',
  status: 'draft',
  shifts: [{ key: 'morning', startTime: '07:00', finishTime: '12:00', weather: 'fine' }],
  rainfall: null,
  notes: '',
  tasks: [],
  events: [],
  equipments: [],
  siengeBuildingId: null,
  siengeId: null,
  sentAt: null,
  sentBy: null,
  lastError: '',
  version: 1,
  createdBy: 'u-1',
  createdAt: '2026-12-14T12:00:00.000Z',
  updatedBy: 'u-1',
  updatedAt: '2026-12-14T12:00:00.000Z',
  ...over,
});
const CREWS: DailyCrew[] = [
  { company: 'ATR', role: 'Engenheiro', quantity: 13 },
  { company: 'GMO', role: 'Pedreiro', quantity: 6 },
  { company: 'IMPERMAD', role: 'Impermeabilizador', quantity: 2 },
  { company: 'LIMA', role: 'Servente', quantity: 3 },
];
const input = (links: DailyCompanyLink[], over: Partial<SiengeBuildInput> = {}): SiengeBuildInput => ({
  report: report(),
  crews: CREWS,
  photos: [],
  support: { siengeBuildingId: 35, locals: [], companyLinks: links, crewTypes: TYPES, siengeUserCode: 'SAMUEL' },
  ...over,
});

test('sugestão: os 10 nomes do Blentt dão as 8 ligações confirmadas em 14/12/2026; IMPERMAD e LIMA, nenhuma', () => {
  const first = (name: string) => suggestCrewTypes(name, TYPES).map(item => `${item.id}:${item.reason}`);
  assert.deepEqual(first('GMO'), ['30:comeco']);
  assert.deepEqual(first('ESS'), ['25:comeco']);
  assert.deepEqual(first('ESS Pinturas LTDA'), ['25:sem-razao-social']);
  assert.deepEqual(first('L. L. S. CONSTRUCAO CIVIL LTDA (LLS)'), ['54:sigla']);
  assert.deepEqual(first('RC'), ['26:comeco']);
  assert.deepEqual(first('ROSA CONSTRUTORA'), ['55:comeco']);
  assert.deepEqual(first('JWS'), ['28:comeco']);
  assert.deepEqual(first('JWS ENGENHARIA LTDA'), ['28:sem-razao-social']);
  assert.deepEqual(first('LF Furação'), ['12:primeira-palavra']);
  assert.deepEqual(first('HOTFLOOR SISTEMAS DE CLIMAT E AUTOM LTDA'), ['20:comeco']);
  assert.deepEqual(first('IMPERMAD'), [], 'ROCHA IMPERMEABILIZAÇÕES é outra empresa');
  assert.deepEqual(first('LIMA'), []);
});

test('sugestão: nunca o coringa; dois parecidos vêm os dois; no máximo 3', () => {
  assert.deepEqual(suggestCrewTypes('OUTRAS EMPRESAS', TYPES, [WILDCARD]), [], 'o coringa não é sugestão');
  const types: SiengeOption[] = [
    { id: 1, label: 'GESSO MINAS' },
    { id: 2, label: 'GESSO SUL' },
    { id: 3, label: 'GESSO NORTE' },
    { id: 4, label: 'GESSO LESTE' },
  ];
  const found = suggestCrewTypes('Gesso Paraná', types);
  assert.equal(found.length, 3);
  assert.ok(found.every(item => item.reason === 'primeira-palavra'));
  assert.deepEqual(suggestCrewTypes('', TYPES), []);
});

test('coringa: a chave reservada nunca casa com empresa e a ligação manual e o nome igual vencem o coringa', () => {
  assert.equal(resolveCrewLink('*coringa', [WILDCARD], TYPES).id, null);
  const links = [WILDCARD, { companyKey: 'gmo', company: 'GMO', crewTypeId: 30 }];
  assert.deepEqual(resolveCrewRoute('GMO', links, TYPES), { id: 30, via: 'link', invalid: null });
  assert.deepEqual(resolveCrewRoute('ATR', links, TYPES), { id: 1, via: 'name', invalid: null });
  assert.deepEqual(resolveCrewRoute('IMPERMAD', links, TYPES), { id: 90, via: 'wildcard', invalid: null });
  assert.deepEqual(resolveCrewRoute('IMPERMAD', [], TYPES), { id: null, via: 'excluded', invalid: null });
  assert.deepEqual(wildcardOption(links, TYPES), { id: 90, label: 'OUTRAS EMPRESAS', valid: true });
  assert.deepEqual(wildcardOption(links, TYPES.slice(0, 3)), { id: 90, label: 'cód. 90', valid: false }, 'desativado no Sienge');
  assert.equal(resolveCrewRoute('IMPERMAD', links, TYPES.slice(0, 3)).via, 'excluded', 'coringa inválido não vale');
  assert.equal(wildcardOption(links, [])?.valid, true, 'Sienge fora não invalida');
});

test('envio com coringa: as 24 pessoas vão, o coringa soma IMPERMAD e LIMA e os nomes vão nas observações', () => {
  const links = [WILDCARD, { companyKey: 'gmo', company: 'GMO', crewTypeId: 30 }];
  const built = buildSiengeDailyReport(input(links, { report: report({ notes: 'Concretagem da laje.' }) }));
  assert.deepEqual(built.blocking, []);
  assert.deepEqual(built.body?.crews, [
    { crewTypeId: 1, quantity: 13, assignment: 'DIRECT_LABOR' },
    { crewTypeId: 30, quantity: 6, assignment: 'THIRD_PARTY' },
    { crewTypeId: 90, quantity: 5, assignment: 'THIRD_PARTY' },
  ]);
  assert.equal(built.body?.notes, 'Concretagem da laje.\n\nMão de obra no coringa OUTRAS EMPRESAS: IMPERMAD 2, LIMA 3.');
  assert.deepEqual(built.wildcard, {
    id: 90,
    label: 'OUTRAS EMPRESAS',
    people: 5,
    names: [
      { name: 'IMPERMAD', quantity: 2 },
      { name: 'LIMA', quantity: 3 },
    ],
  });
  assert.deepEqual(built.excluded, { people: 0, names: [] });
  assert.deepEqual(built.warnings, [
    '5 pessoas de 2 empresas sem ligação vão no coringa OUTRAS EMPRESAS (IMPERMAD 2, LIMA 3). Os nomes vão nas observações do diário.',
  ]);
  assert.deepEqual(
    built.lines.map(line => `${line.name}:${line.via}:${line.id}`),
    ['ATR:name:1', 'GMO:link:30', 'IMPERMAD:wildcard:90', 'LIMA:wildcard:90'],
  );
});

test('envio sem coringa: IMPERMAD e LIMA ficam de fora, com a conta para o "Enviar mesmo assim"', () => {
  const built = buildSiengeDailyReport(input([{ companyKey: 'gmo', company: 'GMO', crewTypeId: 30 }]));
  assert.equal(built.body?.notes, undefined, 'sem coringa, nada nas observações');
  assert.equal(built.wildcard, null);
  assert.deepEqual(built.excluded, {
    people: 5,
    names: [
      { name: 'IMPERMAD', quantity: 2 },
      { name: 'LIMA', quantity: 3 },
    ],
  });
  assert.equal(
    excludedConfirmMessage(built.excluded),
    '5 pessoas de 2 empresas não vão ao Sienge (IMPERMAD 2, LIMA 3). Para enviar assim, marque "Enviar mesmo assim" na conferência.',
  );
  assert.equal(
    excludedConfirmMessage({ people: 1, names: [{ name: 'Topógrafo', quantity: 1 }] }, 'resource'),
    '1 pessoa de 1 função não vai ao Sienge (Topógrafo 1). Para enviar assim, marque "Enviar mesmo assim" na conferência.',
  );
  // A conferência tira este aviso da lista (a caixa de quem fica de fora já traz os nomes): tem de ser o mesmo texto.
  const repeated = excludedWarning(built.excluded);
  assert.equal(repeated, 'Empresas sem tipo de equipe no Sienge (a mão de obra delas não segue): IMPERMAD 2, LIMA 3.');
  assert.ok(built.warnings.includes(repeated));
  assert.equal(excludedWarning({ names: [] }), null);
});

test('aviso: empresas dos últimos dias sem ligação, com primeiro dia e pessoas·dia; o coringa não conta como ligação', () => {
  const entries = [
    { workedOn: '2026-12-01', company: 'LIMA', role: 'Servente', quantity: 5 },
    { workedOn: '2026-12-14', company: 'LIMA', role: 'Servente', quantity: 3 },
    { workedOn: '2026-12-02', company: 'IMPERMAD', role: 'Impermeabilizador', quantity: 3 },
    { workedOn: '2026-12-14', company: 'GMO', role: 'Pedreiro', quantity: 6 },
    { workedOn: '2026-12-14', company: 'ATR', role: 'Engenheiro', quantity: 13 },
  ];
  const links = [WILDCARD, { companyKey: 'gmo', company: 'GMO', crewTypeId: 30 }];
  assert.deepEqual(unlinkedCompanies(entries, links, TYPES), [
    { key: 'lima', name: 'LIMA', since: '2026-12-01', lastDay: '2026-12-14', personDays: 8 },
    { key: 'impermad', name: 'IMPERMAD', since: '2026-12-02', lastDay: '2026-12-02', personDays: 3 },
  ]);
  assert.deepEqual(unlinkedCompanies(entries, links, []), [], 'sem a lista do Sienge, não avisa');
  assert.deepEqual(
    unlinkedCompanies(entries, [], TYPES, 'resource').map(item => item.name),
    ['Engenheiro', 'Servente', 'Pedreiro', 'Impermeabilizador'],
    'na Dreamis, por função',
  );
});
