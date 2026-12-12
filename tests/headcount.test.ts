import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTRACTOR_LABEL,
  OTHERS_LABEL,
  OWN_LABEL,
  crewsOfDay,
  headcountCatalog,
  headcountRanking,
  headcountSeries,
  headcountSummary,
  isIsoDate,
  isOwnCompany,
  isRegisteredCompany,
  launchedDays,
  registeredCompanies,
  registryCoverage,
  weekday,
  workdaysBetween,
  nameOptions,
  type HeadcountData,
  type HeadcountEntry,
} from '../src/domain/headcount';
import {
  applyHeadcountMutation,
  canWriteHeadcount,
  parseHeadcountCommand,
  planHeadcountCommand,
  type HeadcountContext,
} from '../src/application/use-cases/headcount-commands';
import {
  importedHeadcountId,
  matchHeadcountWork,
  parseSheetDate,
  pendingHeadcountImport,
  planHeadcountImport,
} from '../src/application/use-cases/import-headcount';
import { hasApiAccess, hasSectionAccess, MODULES } from '../src/application/module-access';

/** Aba 7, Histograma (11/11/2026): contas da tela, regras dos comandos e importação da planilha. */

const W = 'obra-1';
const NOW = '2026-11-11T15:00:00.000Z';
const ctx = (over: Partial<HeadcountContext> = {}): HeadcountContext => ({ actorId: 'u-1', now: NOW, ...over });
const entry = (id: string, workedOn: string, company: string, role: string, quantity: number, note = ''): HeadcountEntry => ({
  id,
  workId: W,
  workedOn,
  company,
  role,
  quantity,
  note,
  origin: 'app',
  createdBy: 'u-1',
  createdAt: NOW,
  updatedAt: NOW,
});

// Semana de 02 a 08/11/2026 (segunda a domingo).
const WEEK: HeadcountEntry[] = [
  entry('a', '2026-11-02', 'ATR', 'Engenheiro', 1),
  entry('b', '2026-11-02', 'AWA', 'Carpinteiro', 9),
  entry('c', '2026-11-03', 'ATR', 'Engenheiro', 1),
  entry('d', '2026-11-03', 'AWA', 'Carpinteiro', 5),
  entry('e', '2026-11-03', 'AWA', 'Servente', 2, 'faltou 1'),
  entry('f', '2026-11-03', 'Hidrotec', 'Encanador', 4),
  entry('g', '2026-11-07', 'AWA', 'Carpinteiro', 2), // sábado
];
const NOVEMBER = { from: '2026-11-01', to: '2026-11-30' };

test('datas: dia da semana, dias úteis e data que não existe', () => {
  assert.equal(weekday('2026-11-11'), 3, '11/11/2026 é quarta');
  assert.equal(workdaysBetween('2026-11-06', '2026-11-11'), 3, 'seg, ter e qua');
  assert.equal(workdaysBetween('2026-11-11', '2026-11-11'), 0);
  assert.ok(isIsoDate('2026-02-28'));
  assert.ok(!isIsoDate('2026-02-31'));
  assert.ok(!isIsoDate('11/11/2026'));
});

test('próprio é ATR e Takt, em qualquer grafia', () => {
  assert.ok(isOwnCompany('ATR '));
  assert.ok(isOwnCompany('takt'));
  assert.ok(!isOwnCompany('AWA ESTRU'));
});

test('série: o dia soma; a semana é média por dia útil lançado, sem o sábado', () => {
  const daily = headcountSeries(WEEK, NOVEMBER, 'dia', 'vinculo');
  assert.deepEqual(
    daily.points.map(p => [p.label, p.total]),
    [
      ['02/11', 10],
      ['03/11', 12],
      ['07/11', 2],
    ],
  );
  const weekly = headcountSeries(WEEK, NOVEMBER, 'semana', 'vinculo');
  assert.equal(weekly.points.length, 1);
  assert.equal(weekly.points[0].label, '02/11', 'a semana começa na segunda');
  assert.equal(weekly.points[0].days, 2);
  assert.equal(weekly.points[0].total, 11);
  assert.equal(weekly.points[0].values[OWN_LABEL], 1);
  assert.equal(weekly.points[0].values[CONTRACTOR_LABEL], 10);
  const monthly = headcountSeries(WEEK, NOVEMBER, 'mes', 'empresa', 1);
  assert.equal(monthly.points[0].label, 'nov/26');
  assert.deepEqual(monthly.keys, ['AWA', OTHERS_LABEL]);
  assert.equal(monthly.points[0].values.AWA, 8);
  assert.equal(monthly.points[0].values[OTHERS_LABEL], 3);
});

test('série: período só de fim de semana usa os dias que houver; o filtro corta', () => {
  const weekend = headcountSeries(WEEK, { from: '2026-11-07', to: '2026-11-08' }, 'semana', 'funcao');
  assert.equal(weekend.points[0].total, 2);
  assert.equal(headcountSeries(WEEK, { from: '2026-12-01', to: '2026-12-31' }, 'dia', 'vinculo').points.length, 0);
});

test('resumo: média em dia útil, pico e parcela de empreiteiros', () => {
  const s = headcountSummary(WEEK, NOVEMBER);
  assert.equal(s.manDays, 24);
  assert.equal(s.days, 3);
  assert.equal(s.dailyAverage, 11);
  assert.equal(s.peak, 12);
  assert.equal(s.peakDay, '2026-11-03');
  assert.equal(s.contractorShare, 22 / 24);
  assert.equal(s.companies, 3);
  assert.equal(s.roles, 4);
  assert.equal(headcountSummary([], NOVEMBER).dailyAverage, 0);
});

test('ranking por empresa soma as funções do mesmo dia', () => {
  const [awa, hidrotec, atr] = headcountRanking(WEEK, NOVEMBER, 'empresa');
  assert.deepEqual([awa.name, awa.manDays, awa.daysPresent, awa.peak, awa.own], ['AWA', 18, 3, 9, false]);
  assert.equal(hidrotec.name, 'Hidrotec');
  assert.deepEqual([atr.name, atr.own, atr.averagePresent], ['ATR', true, 1]);
  assert.equal(headcountRanking(WEEK, NOVEMBER, 'funcao')[0].name, 'Carpinteiro');
});

test('folha do dia: próprio primeiro, depois as maiores; catálogo do mais usado para o menos', () => {
  assert.deepEqual(launchedDays(WEEK), ['2026-11-02', '2026-11-03', '2026-11-07']);
  const crews = crewsOfDay(WEEK, '2026-11-03');
  assert.deepEqual(
    crews.map(c => [c.company, c.total]),
    [
      ['ATR', 1],
      ['AWA', 7],
      ['Hidrotec', 4],
    ],
  );
  assert.deepEqual(
    crews[1].rows.map(r => [r.role, r.quantity, r.note]),
    [
      ['Carpinteiro', 5, ''],
      ['Servente', 2, 'faltou 1'],
    ],
  );
  const catalog = headcountCatalog(WEEK);
  assert.deepEqual(catalog.companies, ['ATR', 'AWA', 'Hidrotec']);
  assert.deepEqual(catalog.roles, ['Carpinteiro', 'Encanador', 'Engenheiro', 'Servente']);
});

test('sugestões de empresa e função em ordem alfabética, sem pesar acento, maiúscula nem uso', () => {
  const catalog = headcountCatalog([
    entry('a', '2026-11-02', 'Zeta', 'Pedreiro', 30),
    entry('b', '2026-11-03', 'Zeta', 'Pedreiro', 30),
    entry('c', '2026-11-02', 'alfa', 'Ótica', 1),
    entry('d', '2026-11-02', 'Beta', 'Operador', 1),
    entry('e', '2026-11-02', 'Beta', 'Equipe 10', 1),
    entry('f', '2026-11-02', 'Beta', 'Equipe 2', 1),
    entry('g', '2026-11-04', 'Beta', 'pedreiro ', 1),
  ]);
  assert.deepEqual(catalog.companies, ['alfa', 'Beta', 'Zeta'], 'a mais usada (Zeta) não vem primeiro');
  assert.deepEqual(
    catalog.roles,
    ['Equipe 2', 'Equipe 10', 'Operador', 'Ótica', 'Pedreiro'],
    'número pelo valor, acento ignorado, "pedreiro " igual a "Pedreiro" na grafia lançada primeiro',
  );
});

// ----- Comandos -----

const refuses = (fn: () => unknown, message: RegExp) => assert.throws(fn, message);

test('parse: só resta unificar empresa; lançar à mão é recusado com a explicação (04/12/2026)', () => {
  for (const type of ['save_entry', 'delete_entry', 'copy_day'])
    refuses(
      () => parseHeadcountCommand({ type, id: 'a', workId: W, workedOn: '2026-11-04', company: 'ATR', role: 'TST', quantity: 2 }),
      /só pela lista de presença/,
    );
  refuses(() => parseHeadcountCommand({ type: 'outro' }), /desconhecido/);
  refuses(() => parseHeadcountCommand(null), /inválido/);
  refuses(() => parseHeadcountCommand({ type: 'unify_company', workId: W, from: 1, to: 'b' }), /from/);
});

test('a tela aplica a mutação devolvida pelo servidor no que já tem', () => {
  const after = applyHeadcountMutation(WEEK, {
    insert: [entry('n', '2026-11-04', 'ATR', 'TST', 1)],
    update: [{ ...WEEK[0], quantity: 2 }],
    delete: ['g'],
  });
  assert.equal(after.length, 7);
  assert.equal(after.find(e => e.id === 'a')?.quantity, 2);
  assert.ok(!after.some(e => e.id === 'g'));
  assert.ok(after.some(e => e.id === 'n'));
});

// ----- Ligação com o cadastro da obra (30/11/2026) -----

const TEAMS = [
  { company: 'AWA ' },
  { company: 'Awa' },
  { company: 'Awa' },
  { company: 'REDIL ALUGUEL DE ANDAIMES' },
  { company: 'Hidrotec' },
  { company: '  ' },
];

test('cadastro: uma empresa por empreiteiro, na grafia mais usada, e entra nas sugestões antes do 1º lançamento', () => {
  const registered = registeredCompanies(TEAMS);
  assert.deepEqual(registered, ['Awa', 'Hidrotec', 'REDIL ALUGUEL DE ANDAIMES']);
  const catalog = headcountCatalog(WEEK, registered);
  assert.deepEqual(
    catalog.companies,
    ['ATR', 'AWA', 'Hidrotec', 'REDIL ALUGUEL DE ANDAIMES'],
    'a Redil aparece sem lançamento; AWA fica na grafia já lançada',
  );
  assert.equal(isRegisteredCompany('redil aluguel de andaimes ', registered), true);
  assert.equal(isRegisteredCompany('Redil', registered), false);
  assert.equal(isRegisteredCompany('ATR', registered), true, 'mão de obra própria não precisa de cadastro');
});

test('cobertura do cadastro: homens-dia ligados e as empresas de fora, da maior para a menor', () => {
  const entries = [
    ...WEEK,
    entry('x', '2026-11-04', 'JPM INSTALAÇÕES', 'Eletricista', 3),
    entry('y', '2026-11-05', 'JPM INSTALAÇÕES', 'Eletricista', 4),
    entry('z', '2026-11-05', 'Redil', 'Montador', 2),
  ];
  const coverage = registryCoverage(entries, registeredCompanies(TEAMS));
  assert.equal(coverage.manDays, 33);
  assert.equal(coverage.linkedManDays, 24, 'ATR (própria), AWA e Hidrotec');
  assert.deepEqual(coverage.unregistered, [
    { name: 'JPM INSTALAÇÕES', manDays: 7, daysPresent: 2, lastDay: '2026-11-05' },
    { name: 'Redil', manDays: 2, daysPresent: 1, lastDay: '2026-11-05' },
  ]);
});

test('unify_company leva os lançamentos para a empresa do cadastro e soma o que coincide', () => {
  const registered = ['JPM', 'Hidrotec'];
  const current: HeadcountData = {
    entries: [
      entry('a', '2026-11-02', 'JPM INSTALAÇÕES', 'Eletricista', 3),
      entry('b', '2026-11-03', 'JPM INSTALAÇÕES', 'Eletricista', 4, 'faltou 1'),
      entry('c', '2026-11-03', 'jpm', 'eletricista', 2, 'extra'),
      entry('d', '2026-11-03', 'Hidrotec', 'Encanador', 4),
    ],
  };
  const run = (from: string, to: string) =>
    planHeadcountCommand(current, { type: 'unify_company', workId: W, from, to }, ctx({ registeredCompanies: registered }), W);
  const mutation = run('jpm instalações', 'JPM');
  assert.deepEqual(mutation.delete, ['b']);
  assert.deepEqual(
    mutation.update.map(e => [e.id, e.company, e.quantity, e.note]),
    [
      ['a', 'jpm', 3, ''],
      ['c', 'jpm', 6, 'extra · faltou 1'],
    ],
    'o destino fica na grafia já lançada; a mesma função no mesmo dia soma',
  );
  const after = applyHeadcountMutation(current.entries, mutation);
  assert.equal(registryCoverage(after, registered).unregistered.length, 0);
  assert.equal(
    after.reduce((sum, e) => sum + e.quantity, 0),
    13,
    'nenhum homem-dia se perde',
  );

  refuses(() => run('JPM INSTALAÇÕES', 'Empresa de fora'), /não está no cadastro/);
  refuses(() => run('Hidrotec', 'JPM'), /já está no cadastro/);
  refuses(() => run('Ninguém', 'JPM'), /não tem lançamentos/);
  refuses(() => run('JPM', 'jpm'), /diferente/);
  const own: HeadcountData = { entries: [entry('o', '2026-11-02', 'ATR', 'Engenheiro', 1)] };
  refuses(
    () =>
      planHeadcountCommand(own, { type: 'unify_company', workId: W, from: 'ATR', to: 'JPM' }, ctx({ registeredCompanies: registered }), W),
    /mão de obra própria/,
  );
  assert.deepEqual(parseHeadcountCommand({ type: 'unify_company', workId: W, from: 'a', to: 'b' }), {
    type: 'unify_company',
    workId: W,
    from: 'a',
    to: 'b',
  });
});

test('quem grava: todos os papéis menos consulta; o módulo é liberado por pessoa', () => {
  assert.ok(canWriteHeadcount({ role: 'planner' }));
  assert.ok(canWriteHeadcount({ role: 'admin' }));
  assert.ok(!canWriteHeadcount({ role: 'viewer' }));
  assert.ok(!canWriteHeadcount(null));
  const none = { developer: false, modules: [] };
  const granted = { developer: false, modules: ['histograma'] };
  assert.equal(hasSectionAccess('histograma', none), false);
  assert.equal(hasSectionAccess('histograma', granted), true);
  assert.equal(hasApiAccess('/api/histograma/commands', none), false);
  assert.equal(hasApiAccess('/api/histograma/commands', granted), true);
  assert.ok(MODULES.some(m => m.section === 'histograma' && !m.open));
});

// ----- Importação -----

const HEADER = ['Obra', 'Data', 'Empresa', 'Função', 'Número de funcionários', 'Observação'];
const WORKS = [
  { id: 'w-blt', name: 'Blentt', code: 'BLT' },
  { id: 'w-brz', name: 'Brizz', code: 'BRZ' },
];
const importCtx = { actorId: 'admin-1', now: NOW, today: '2026-11-11' };

test('importação: data da planilha e obra pelo código, nome ou apelido', () => {
  assert.equal(parseSheetDate('01/09/2026'), '2026-09-01');
  assert.equal(parseSheetDate('22/0/2026'), null);
  assert.equal(parseSheetDate('31/02/2026'), null);
  assert.equal(matchHeadcountWork('blt', WORKS)?.id, 'w-blt');
  assert.equal(matchHeadcountWork('BRIZZ', WORKS)?.id, 'w-brz');
  assert.equal(matchHeadcountWork('MYS', WORKS), undefined);
  assert.equal(matchHeadcountWork('MYS', WORKS, { MYS: 'BLT' })?.id, 'w-blt');
});

test('importação: unifica grafias, soma repetidas e relata o que ficou de fora', () => {
  const plan = planHeadcountImport(
    [
      HEADER,
      ['BRZ', '01/09/2026', 'ATR ', 'Técnico em Edf', '1'],
      ['BRZ', '01/09/2026', 'ATR ', 'Engenheiro', '1'],
      ['BRZ', '01/09/2026', 'ATR', 'Técnico em Edf', '1', 'atestado'], // repetida: soma
      ['BRZ', '02/09/2026', 'ATR ', 'engenheiro ', '1'],
      ['BRZ', '22/0/2026', 'ATR', 'Engenheiro', '1'], // data impossível
      ['', '', 'METROFORM', 'Aux Montador', '1'], // sem obra
      ['BRZ', '03/09/2026', 'ATR', 'Mestre', '0'], // zero
      ['BRZ', '03/09/2026', 'ATR', 'Mestre', ''], // sem quantidade
      ['BRZ', '03/09/2027', 'ATR', 'Mestre', '1'], // futuro
      ['BRZ', '03/09/2026', 'Trento', 'Carpinteiro', '´3'], // sujeira no número
      ['MYS', '03/09/2026', 'ATR', 'Mestre', '1'], // obra que o sistema não tem
      ['', '', '', '', ''],
    ],
    WORKS,
    importCtx,
  );
  const { report } = plan;
  assert.equal(report.rows, 11);
  assert.deepEqual(
    [report.noWork, report.badDateTotal, report.zero, report.badQuantity, report.futureDate, report.merged],
    [1, 1, 1, 1, 1, 1],
  );
  assert.deepEqual(report.badDate[0], { line: 6, work: 'BRZ', value: '22/0/2026' });
  assert.deepEqual(report.unknownWorks, { MYS: 1 });
  const entries = plan.byWork.get('w-brz')!;
  assert.equal(entries.length, 4);
  const tecnico = entries.find(e => e.role === 'Técnico em Edf')!;
  assert.deepEqual([tecnico.company, tecnico.quantity, tecnico.note, tecnico.origin], ['ATR', 2, 'atestado', 'planilha']);
  // Empate de grafia (uma de cada): vale uma só para as duas linhas.
  assert.equal(new Set(entries.filter(e => e.role.toLowerCase() === 'engenheiro').map(e => e.role)).size, 1);
  assert.equal(entries.find(e => e.company === 'Trento')?.quantity, 3);
  assert.equal(tecnico.id, importedHeadcountId('w-brz', '2026-09-01', 'ATR', 'Técnico em Edf'));
});

test('importação: rodar de novo não duplica nem atropela o que foi lançado na tela', () => {
  const rows = [HEADER, ['BLT', '03/11/2026', 'AWA', 'Carpinteiro', '5'], ['BLT', '04/11/2026', 'AWA', 'Carpinteiro', '6']];
  const planned = planHeadcountImport(rows, WORKS, importCtx).byWork.get('w-blt')!;
  assert.equal(pendingHeadcountImport(planned, []).length, 2);
  assert.equal(pendingHeadcountImport(planned, planned).length, 0, 'mesmos ids');
  const typed = [{ ...entry('tela-1', '2026-11-04', 'awa', 'CARPINTEIRO', 7), workId: 'w-blt' }];
  assert.deepEqual(
    pendingHeadcountImport(planned, typed).map(e => e.workedOn),
    ['2026-11-03'],
    'o dia lançado na tela fica como está',
  );
});

test('lista suspensa de nomes: alfabética, filtra sem acento e oferece o nome novo', () => {
  const choices = [
    { name: 'Reboco', hint: 'm²' },
    { name: 'Alvenaria', hint: 'm²' },
    { name: 'Aço', hint: 'kg' },
    { name: 'Reboco de fachada' },
  ];
  // Sem texto: todos, em ordem alfabética, nenhum "novo"; a dica (unidade) vem junto.
  assert.deepEqual(
    nameOptions(choices).map(o => o.name),
    ['Aço', 'Alvenaria', 'Reboco', 'Reboco de fachada'],
  );
  assert.equal(nameOptions(choices)[0].hint, 'kg');
  assert.ok(nameOptions(choices, '   ').every(o => !o.isNew));
  // Digitado igual a um da lista (outra caixa, sem acento): ele vem primeiro, sem a linha de nome novo.
  assert.deepEqual(
    nameOptions(choices, 'REBOCO').map(o => [o.name, o.isNew]),
    [
      ['Reboco', false],
      ['Reboco de fachada', false],
    ],
  );
  assert.deepEqual(
    nameOptions(choices, 'aco').map(o => o.name),
    ['Aço'],
  );
  // Parte do nome: o que combina e, no fim, o texto digitado como nome novo (limpo de espaços).
  assert.deepEqual(
    nameOptions(choices, '  fachada  ').map(o => [o.name, o.isNew]),
    [
      ['Reboco de fachada', false],
      ['fachada', true],
    ],
  );
  assert.deepEqual(nameOptions(choices, 'Contrapiso'), [{ name: 'Contrapiso', isNew: true }]);
  // Grafias repetidas viram uma só (a primeira); nome vazio sai.
  assert.deepEqual(
    nameOptions([{ name: 'Pedreiro ' }, { name: 'pedreiro' }, { name: '' }, { name: 'Servente' }]).map(o => o.name),
    ['Pedreiro', 'Servente'],
  );
  // Lista vazia: nada até digitar.
  assert.deepEqual(nameOptions([]), []);
  assert.deepEqual(nameOptions([], 'Pintura'), [{ name: 'Pintura', isNew: true }]);
});
