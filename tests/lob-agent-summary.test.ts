import test from 'node:test';
import assert from 'node:assert/strict';
import type { LobActivity, LobBaseline, LobData } from '../src/domain/lob';
import {
  durationGap,
  durationGapText,
  lobAgentSummary,
  lobDurations,
  lobDurationsText,
  planDurationText,
  type LobDurations,
} from '../src/domain/lob-agent-summary';

/** Durações da Linha de Balanço (02/12/2026, cartões "Duração da linha de base" e "Duração do planejamento" da aba
 * 1.1): a conta, a linha de base escolhida e a frase que os dashboards, os PDFs e a Claudia repetem. */

const W = 'w1';
const stamp = { createdAt: '2026-10-01T12:00:00Z', updatedAt: '2026-10-01T12:00:00Z' };
const act = (id: string, start: string, durationDays: number): LobActivity => ({
  id,
  workId: W,
  serviceId: 'S1',
  localId: `L-${id}`,
  start,
  durationDays,
  ...stamp,
});
// Segunda a sexta, sem feriados: a1 vai de 05/10 a 16/10; a2, de 19/10 a 30/10.
const ACTIVITIES = [act('a1', '2026-10-05', 10), act('a2', '2026-10-19', 10)];
const baseline = (id: string, automatic: boolean, createdAt: string, a2Start: string): LobBaseline => ({
  id,
  workId: W,
  name: `Base ${id}`,
  automatic,
  createdBy: 'u1',
  createdAt,
  snapshot: ACTIVITIES.map(a => ({
    activityId: a.id,
    serviceId: a.serviceId,
    localId: a.localId,
    start: a.id === 'a2' ? a2Start : a.start,
    durationDays: a.durationDays,
  })),
});
const BASELINES = [
  baseline('m-old', false, '2026-09-01T12:00:00Z', '2026-10-12'),
  baseline('m-new', false, '2026-09-20T12:00:00Z', '2026-10-12'),
  // A automática, mais nova, nunca é a do IDP sem escolha.
  baseline('auto', true, '2026-09-30T12:00:00Z', '2026-11-02'),
];

test('lobDurations: o plano pelos blocos e a linha de base do IDP (a manual mais recente, ou a escolhida)', () => {
  const durations = lobDurations({ activities: ACTIVITIES, baselines: BASELINES });
  // 05/10 a 30/10 = 26 dias corridos ÷ 30,4375 = 0,85 → 0,9; na base, a2 terminava em 23/10: 19 dias = 0,6.
  assert.deepEqual(durations, {
    plan: { start: '2026-10-05', finish: '2026-10-30', months: 0.9 },
    baseline: { name: 'Base m-new', start: '2026-10-05', finish: '2026-10-23', months: 0.6 },
  });
  // A escolhida na tela vale, mesmo automática; de 05/10 a 13/11 são 40 dias = 1,3 mês.
  assert.deepEqual(lobDurations({ activities: ACTIVITIES, baselines: BASELINES }, 'auto').baseline, {
    name: 'Base auto',
    start: '2026-10-05',
    finish: '2026-11-13',
    months: 1.3,
  });
  // Sem bloco, sem plano; sem manual, sem linha de base; foto vazia, sem duração.
  assert.deepEqual(lobDurations({ activities: [], baselines: [] }), {});
  assert.equal(lobDurations({ activities: ACTIVITIES, baselines: [BASELINES[2]] }).baseline, undefined);
  assert.equal(lobDurations({ activities: ACTIVITIES, baselines: [{ ...BASELINES[1], snapshot: [] }] }).baseline, undefined);
});

test('a frase das durações: completa, sem linha de base, empate, plano mais curto e versão curta', () => {
  const both: LobDurations = {
    plan: { start: '2025-06-02', finish: '2027-07-22', months: 25.7 },
    baseline: { name: 'LB março', start: '2025-06-02', finish: '2027-06-15', months: 24.5 },
  };
  assert.equal(durationGap(both), 1.2);
  assert.equal(lobDurationsText(both), 'Duração da linha de base 24,5 meses (“LB março”) · planejamento 25,7 meses (+1,2 mês)');
  assert.equal(planDurationText(both), 'planejamento 25,7 meses (+1,2 mês vs linha de base)');

  const shorter: LobDurations = { ...both, plan: { ...both.plan!, months: 23.7 } };
  assert.equal(durationGap(shorter), -0.8);
  assert.equal(lobDurationsText(shorter), 'Duração da linha de base 24,5 meses (“LB março”) · planejamento 23,7 meses (−0,8 mês)');

  const same: LobDurations = { ...both, plan: { ...both.plan!, months: 24.5 } };
  assert.equal(durationGapText(durationGap(same)!), 'igual à linha de base');
  assert.equal(
    lobDurationsText(same),
    'Duração da linha de base 24,5 meses (“LB março”) · planejamento 24,5 meses (igual à linha de base)',
  );
  assert.equal(planDurationText(same), 'planejamento 24,5 meses (igual à linha de base)');

  assert.equal(lobDurationsText({ plan: both.plan }), 'Duração do planejamento 25,7 meses (sem linha de base)');
  assert.equal(planDurationText({ plan: both.plan }), 'planejamento 25,7 meses (sem linha de base)');
  assert.equal(lobDurationsText({ baseline: both.baseline }), 'Duração da linha de base 24,5 meses (“LB março”)');
  assert.equal(planDurationText({ baseline: both.baseline }), '');
  assert.equal(lobDurationsText({}), '');
  assert.equal(durationGap({ plan: both.plan }), undefined);
});

test('lobAgentSummary traz as durações (o dossiê da Claudia as diz)', () => {
  const lob = {
    locals: [],
    services: [{ id: 'S1', workId: W, name: 'Alvenaria', color: '#2563eb', orderIndex: 0, ...stamp }],
    activities: ACTIVITIES,
    dependencies: [],
    baselines: BASELINES,
    launches: [],
    measurements: [],
    items: [],
    photos: [],
    costs: [],
  } as unknown as LobData;
  const summary = lobAgentSummary(lob, '2026-10-27')!;
  assert.equal(summary.durations.plan?.months, 0.9);
  assert.equal(summary.durations.baseline?.name, 'Base m-new');
});
