import test from 'node:test';
import assert from 'node:assert/strict';
import type { LobActivity, LobData, LobDependency } from '../src/domain/lob';
import { lobAgentSummary, lobMilestoneReportLines, lobMilestonesText, lobServiceSituation } from '../src/domain/lob-agent-summary';
import { lobReport } from '../src/application/use-cases/agent-global-tools';
import { lobServicesText } from '../src/application/use-cases/agent-tools';

/** A Claudia lê marcos e tipos de ligação (16/12/2026, regras 20 a 22 do modelo da Giovanna). 14/12/2026 é segunda. */
const AT = '2026-12-01T12:00:00.000Z';
const stamp = { workId: 'w', createdAt: AT, updatedAt: AT };
const block = (
  id: string,
  serviceId: string,
  localId: string | null,
  start: string,
  durationDays: number,
  extra: Partial<LobActivity> = {},
) => ({ id, serviceId, localId, start, durationDays, ...stamp, ...extra }) as LobActivity;
const dep = (id: string, p: string, s: string, lagDays: number, type?: LobDependency['type']): LobDependency => ({
  id,
  workId: 'w',
  predecessorId: p,
  successorId: s,
  lagDays,
  kind: 'fs',
  ...(type ? { type } : {}),
  createdAt: AT,
});
const lob = (): LobData => ({
  locals: [
    { id: 'L1', name: '1º pav', orderIndex: 0, ...stamp },
    { id: 'L2', name: '2º pav', orderIndex: 1, ...stamp },
  ],
  services: [
    { id: 'EST', name: 'Estrutura', color: '#000000', orderIndex: 0, ...stamp },
    { id: 'REB', name: 'Reboco', color: '#000000', orderIndex: 1, ...stamp },
    { id: 'FIM', name: 'Fim da estrutura', color: '#000000', orderIndex: 2, milestone: true, ...stamp },
  ],
  activities: [
    block('e1', 'EST', 'L1', '2026-12-01', 5),
    block('e2', 'EST', 'L2', '2026-12-08', 5),
    block('r1', 'REB', 'L1', '2026-12-10', 5),
    // Obra inteira, no último dia da estrutura do 2º, com prazo na sexta 18/12.
    block('fim', 'FIM', null, '2026-12-14', 0, { deadline: '2026-12-18' }),
  ],
  dependencies: [dep('d1', 'e1', 'e2', 0), dep('d2', 'e1', 'r1', 7, 'II'), dep('d3', 'e2', 'fim', -1)],
  baselines: [],
  launches: [],
  measurements: [],
  items: [],
  photos: [],
  costs: [],
});
const TODAY = '2026-12-16';

test('resumo da Claudia: o marco da obra inteira não conta como local, e os marcos e os tipos vêm no resumo', () => {
  const summary = lobAgentSummary(lob(), TODAY)!;
  assert.equal(summary.locals, 2);
  assert.equal(summary.blocks, 4);
  const milestone = summary.services.find(s => s.id === 'FIM')!;
  assert.equal(milestone.firstLocal, undefined);
  assert.equal(lobServiceSituation(milestone), 'marco: atrasado');
  assert.equal(summary.milestones?.total, 1);
  assert.equal(summary.linkTypes, '3 ligações: 2 TI, 1 II');
  assert.equal(
    lobMilestonesText(summary.milestones!),
    'Marcos: 1 (1 atrasado). Próximos em aberto: 14/12 · Fim da estrutura · Obra inteira · prazo 18/12 · atrasado 2 d.u.',
  );
});

test('listar_servicos_macro e consultar_lob trazem os marcos e as ligações que não são TI', () => {
  const macro = lobServicesText(lob(), TODAY)!;
  assert.match(macro, /Fim da estrutura \| - \| 1 \| 14\/12\/2026 \| 14\/12\/2026 \| - \| .* \| marco: atrasado/);
  assert.match(macro, /Marcos: 1 \(1 atrasado\)/);
  assert.match(macro, /Ligações: 3 ligações: 2 TI, 1 II/);
  const report = lobReport(lob(), { id: 'w', name: 'Obra', code: 'OBR', active: true }, TODAY);
  assert.match(report, /Marcos \(1: 0 cumpridos, 1 atrasado;/);
  assert.match(report, /- 14\/12 · Fim da estrutura · Obra inteira · prazo 18\/12 · atrasado 2 d\.u\./);
  assert.match(report, /- Estrutura › 1º pav → Reboco › 1º pav: II\+7/);
  // O bloco atrasado da obra inteira sai com "Obra inteira" no lugar do local.
  assert.match(report, /- Fim da estrutura · Obra inteira \| previsto/);
});

test('sem marco e com todas as ligações TI, nada a mais', () => {
  const data = lob();
  data.activities = data.activities.filter(a => a.id !== 'fim');
  data.dependencies = [dep('d1', 'e1', 'e2', 0)];
  assert.deepEqual(lobMilestoneReportLines(data, TODAY), []);
  const summary = lobAgentSummary(data, TODAY)!;
  assert.equal(summary.milestones, undefined);
  assert.equal(summary.linkTypes, undefined);
});
