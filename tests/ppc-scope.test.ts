import test from 'node:test';
import assert from 'node:assert/strict';
import type { NonFulfillmentCause, Team, WeeklyCommitment } from '../src/domain/entities';
import { buildBriefing } from '../src/domain/agent-briefing';
import { countsInPpc, isPpcExcludedCompany, lineCompany, ppcLines } from '../src/domain/ppc-scope';
import { addDays } from '../src/domain/validation';
import { referenceOf } from '../src/modules/dashboard/model';
import { buildShortTermPanel, periodCompanies, shortTermCompanies } from '../src/modules/dashboard/short-term-panel';
import { runAgentTool, type ToolContext } from '../src/application/use-cases/agent-tools';
import { S43, TODAY, WEEK_ONE, WORK, fixture, longTermPlan } from './fixtures/agent-planning';

/** ATR ENG fora do PPC (12/12/2026, pedido do usuário): "em todos os dados de PPC (Dashboards e e-mails) o planejamento
 * deve desconsiderar ATR ENG (equipes de escritório)". */

const stamp = { createdAt: '', updatedAt: '' };
const team = (id: string, company: string): Team => ({ id, workId: 'blt', company, name: id, weeklyCapacity: 5, ...stamp });
let seq = 0;
const line = (weekStart: string, over: Partial<WeeklyCommitment> = {}): WeeklyCommitment => ({
  id: `c${++seq}`,
  workId: 'blt',
  name: 'Alvenaria',
  supplier: '',
  weekStart,
  weekEnd: addDays(weekStart, 5),
  responsibleId: 'u',
  startDate: weekStart,
  endDate: weekStart,
  ...stamp,
  ...over,
});
function week(
  weekStart: string,
  sim: number,
  causes: NonFulfillmentCause[],
  pending = 0,
  over: Partial<WeeklyCommitment> = {},
): WeeklyCommitment[] {
  return [
    ...Array.from({ length: sim }, () => line(weekStart, { fulfilled: true, ...over })),
    ...causes.map(cause => line(weekStart, { fulfilled: false, cause, ...over })),
    ...Array.from({ length: pending }, () => line(weekStart, over)),
  ];
}

test('a empresa da ATR ENG é reconhecida com qualquer grafia; "ATR" sozinho e outras empresas continuam no PPC', () => {
  for (const name of [
    'ATR ENG',
    'atr eng',
    ' ATR  Eng. ',
    'ATR-ENG',
    'ATRENG',
    'ATR ENGENHARIA',
    'Atr Engenharia Ltda',
    'ATR ENG escritório',
  ])
    assert.equal(isPpcExcludedCompany(name), true, name);
  for (const name of ['ATR', 'ATR Incorporadora', 'MATRIX PINTURAS', 'ATR ENGESA', 'SM MARTINS', '', undefined])
    assert.equal(isPpcExcludedCompany(name), false, String(name));
});

test('a empresa da linha é a Empresa escrita; vazia, a da equipe (como a planilha)', () => {
  const teams = [team('esc', 'ATR ENG'), team('ele', 'Eletro Sul')];
  assert.equal(lineCompany({ supplier: 'Hidrotec', teamId: 'esc' }, teams), 'Hidrotec');
  assert.equal(lineCompany({ supplier: '  ', teamId: 'esc' }, teams), 'ATR ENG');
  assert.equal(lineCompany({ supplier: '' }, teams), '');
  assert.equal(countsInPpc({ supplier: '', teamId: 'esc' }, teams), false);
  assert.equal(countsInPpc({ supplier: 'Hidrotec', teamId: 'esc' }, teams), true);
  assert.equal(countsInPpc({ supplier: 'ATR ENG', teamId: 'ele' }, teams), false);
  const rows = [line('2026-11-02', { supplier: 'Hidrotec' }), line('2026-11-02')];
  assert.equal(ppcLines(rows, teams), rows, 'sem ATR ENG, a mesma lista');
});

test('aba 0: o quadro do curto prazo ignora a ATR ENG no PPC, na apuração, nas causas e nos empreiteiros', () => {
  const teams = [team('esc', 'ATR ENG'), team('t1', 'Hidrotec')];
  const monday = '2026-11-02';
  const next = addDays(monday, 7);
  const field = [
    ...week(monday, 8, ['Falta de Material', 'Falta de Material'], 0, { supplier: 'Hidrotec' }),
    ...week(next, 9, ['Intempéries'], 0, { teamId: 't1' }),
  ];
  const office = [
    ...week(monday, 0, ['Falha de Planejamento', 'Falha de Planejamento', 'Falha de Planejamento'], 1, { supplier: 'ATR ENG' }),
    ...week(next, 1, ['Retrabalho'], 2, { teamId: 'esc' }),
  ];
  const work = { id: 'blt', name: 'Blentt', code: 'BLT' };
  const ref = referenceOf(next, addDays(next, 5), monday);
  const build = (rows: WeeklyCommitment[]) => buildShortTermPanel({ commitments: rows, teams, work }, ref, { week: next })!;
  const plain = build(field);
  const mixed = build([...field, ...office]);
  // A semana com linha da ATR ENG sem Status continua apurada, e os números são os mesmos de sem ela.
  assert.equal(mixed.closing.current?.pending, 0);
  assert.equal(mixed.closing.current?.percent, 90);
  assert.equal(mixed.closing.previous?.percent, 80);
  assert.deepEqual(mixed.closing, plain.closing);
  assert.deepEqual(mixed.history, plain.history);
  assert.deepEqual(mixed.period, plain.period);
  assert.ok(!mixed.closing.pareto.some(item => item.cause === 'Falha de Planejamento' || item.cause === 'Retrabalho'));
  assert.deepEqual(
    shortTermCompanies([...field, ...office], teams).map(option => option.value),
    ['Hidrotec'],
  );
  assert.deepEqual(
    periodCompanies([...field, ...office], teams, [monday, next]).map(item => [item.name, item.planned, item.fulfilled]),
    [['Hidrotec', 20, 17]],
  );
  // A obra que só tem linha da ATR ENG fica sem o quadro, como a obra sem linha.
  assert.equal(buildShortTermPanel({ commitments: office, teams, work }, ref, { week: next }), undefined);
});

test('Claudia: o dossiê e "listar_semana" contam o PPC sem a ATR ENG e dizem quantas linhas dela ficaram de fora', () => {
  const data = fixture();
  const base = data.commitments.find(c => c.workId === WORK && c.weekStart === S43)!;
  const before = runAgentTool('listar_semana', { semana: 'atual' }, ctxOf(fixture()));
  data.commitments.push(
    { ...base, id: 'office-1', name: 'Reunião de compatibilização', supplier: 'ATR ENG', fulfilled: false, cause: 'Falha de Planejamento' },
    { ...base, id: 'office-2', name: 'Medição do empreiteiro', supplier: 'ATR ENG', fulfilled: true },
  );
  const out = runAgentTool('listar_semana', { semana: 'atual' }, ctxOf(data));
  const head = (text: string) => text.split('\n')[0];
  const counted = head(before.result).replace(/^Semana \d+ \([^)]*\): /, '');
  assert.match(head(out.result), /2 da ATR ENG \(equipes de escritório, fora do PPC\); no PPC: /);
  // A conta das que entram no PPC é a mesma de antes das linhas da ATR ENG.
  const total = Number(counted.match(/^(\d+) linhas/)![1]);
  assert.ok(head(out.result).includes(`${total + 2} linhas, 2 da ATR ENG`));
  assert.ok(head(out.result).endsWith(counted.replace(/^\d+ linhas, /, `${total} ${total === 1 ? 'linha' : 'linhas'}, `)));
  // As linhas continuam listadas, para a Claudia poder apontá-las.
  assert.ok(out.result.includes('Reunião de compatibilização'));

  const plain = buildBriefing({ data: fixture(), workId: WORK, today: TODAY, levels: ['curto'], weekOne: WEEK_ONE });
  const briefing = buildBriefing({ data, workId: WORK, today: TODAY, levels: ['curto'], weekOne: WEEK_ONE });
  assert.equal(briefing.curto?.officeLines, 2);
  assert.equal(plain.curto?.officeLines, 0);
  assert.deepEqual({ ...briefing.curto, officeLines: 0 }, plain.curto);
  assert.ok(briefing.text.includes('Fora do PPC: 2 linhas da ATR ENG (equipes de escritório) na semana atual.'));
  assert.ok(!plain.text.includes('Fora do PPC'));
});

const ctxOf = (data: ReturnType<typeof fixture>): ToolContext => ({
  data,
  workId: WORK,
  today: TODAY,
  actor: { id: 'u-planner', role: 'planner' },
  levels: ['longo', 'medio', 'curto'],
  weekOne: WEEK_ONE,
  longTermPlan,
  newId: () => 'prop',
});
