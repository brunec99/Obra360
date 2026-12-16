import test from 'node:test';
import assert from 'node:assert/strict';
import { LOB_TABLES, parseLobCommand, planLobCommand, type LobContext, type LobMutation } from '../src/application/use-cases/lob-commands';
import { buildLobHistoryEntry, describeLobHistory } from '../src/application/use-cases/lob-history';
import {
  addWorkdays,
  emptyLobData,
  linkTypeOf,
  type FlowService,
  type LobActivity,
  type LobData,
  type ServiceFlow,
} from '../src/domain/lob';
import { flowChangedSince, flowChangeTouchesLob, flowSyncLines, planFlowSync, withoutStandardActivity } from '../src/domain/lob-flow-sync';

/** Atualizar a Linha de Balanço pelo fluxo (03/12/2026). Obra com três pavimentos (P1 a P3), fluxo
 * Estrutura (10 d) → Alvenaria (10 d, espera 5) → Contrapiso (5 d), lançado de baixo para cima a partir da
 * segunda 04/01/2027, com a equipe seguindo de um pavimento ao outro. Hoje é 03/12/2026. */

const W = 'obra-1';
const NOW = '2026-12-03T12:00:00.000Z';
const TODAY = '2026-12-03';
const OLD = '2026-11-01T12:00:00.000Z';
let seq = 0;
const ctx = (): LobContext => ({ actorId: 'u1', now: NOW, today: TODAY, newId: () => `id-${++seq}` });

const EST: FlowService = { id: 'f-est', name: 'Estrutura', color: '#2a78d6', durationDays: 10, predecessors: [] };
const ALV: FlowService = {
  id: 'f-alv',
  name: 'Alvenaria',
  color: '#eb6834',
  durationDays: 10,
  predecessors: [{ serviceId: 'f-est', lagDays: 5 }],
};
const CON: FlowService = {
  id: 'f-con',
  name: 'Contrapiso',
  color: '#1baf7a',
  durationDays: 5,
  predecessors: [{ serviceId: 'f-alv', lagDays: 0 }],
};

const flow = (services: FlowService[], revision = 1): ServiceFlow => ({
  id: 'flow-1',
  name: 'Residencial',
  direction: 'bottom_up',
  services,
  revision,
  createdBy: 'u1',
  createdAt: OLD,
  updatedBy: 'u1',
  updatedAt: revision === 1 ? OLD : NOW,
});

function apply(data: LobData, m: LobMutation): LobData {
  const next = { ...data } as LobData;
  for (const t of LOB_TABLES) {
    const del = new Set(m.delete[t]);
    let rows = (data[t] as { id: string }[]).filter(r => !del.has(r.id));
    for (const row of m.update[t] as { id: string }[]) rows = rows.map(r => (r.id === row.id ? { ...r, ...row } : r));
    rows.push(...(m.insert[t] as { id: string }[]));
    (next as unknown as Record<string, unknown>)[t] = rows;
  }
  return next;
}

/** A obra com o fluxo lançado em P1 a P3 (pela mesma conta do comando `launch_flow`). */
function launched(services = [EST, ALV, CON]): LobData {
  const base: LobData = {
    ...emptyLobData(),
    locals: ['P1', 'P2', 'P3'].map((name, i) => ({ id: `l${i + 1}`, workId: W, name, orderIndex: i, createdAt: OLD, updatedAt: OLD })),
  };
  const command = parseLobCommand({
    type: 'launch_flow',
    workId: W,
    flowId: 'flow-1',
    params: { localIds: ['l1', 'l2', 'l3'], start: '2027-01-04', direction: 'bottom_up', rhythm: { kind: 'continuous' } },
  });
  return apply(base, planLobCommand(base, command, ctx(), { flow: flow(services) }));
}
const sync = (data: LobData, f: ServiceFlow, removeDropped = false) =>
  planLobCommand(data, { type: 'sync_flow', workId: W, flowId: f.id, removeDropped }, ctx(), { flow: f });
const plan = (data: LobData, f: ServiceFlow, removeDropped = false) =>
  planFlowSync({ workId: W, flow: f, data, today: TODAY, now: NOW, newId: () => `p-${++seq}`, removeDropped });
const serviceId = (data: LobData, name: string) => data.services.find(s => s.name === name)!.id;
const block = (data: LobData, service: string, local: string) =>
  data.activities.find(a => a.serviceId === serviceId(data, service) && a.localId === local)!;
const linksOf = (data: LobData, kind: 'fs' | 'crew' = 'fs') =>
  data.dependencies
    .filter(d => d.kind === kind)
    .map(d => {
      const name = (a: LobActivity) => `${data.services.find(s => s.id === a.serviceId)!.name}@${a.localId}`;
      const p = data.activities.find(a => a.id === d.predecessorId)!;
      const s = data.activities.find(a => a.id === d.successorId)!;
      return `${name(p)}>${name(s)}+${d.lagDays}`;
    })
    .sort();

test('launch_flow guarda a revisão e a foto dos serviços do fluxo no lançamento', () => {
  const data = launched();
  assert.equal(data.launches.length, 1);
  assert.equal(data.launches[0].params.flowRevision, 1);
  assert.deepEqual(
    data.launches[0].params.flowServices?.map(s => s.id),
    ['f-est', 'f-alv', 'f-con'],
  );
  assert.equal(data.activities.length, 9);
});

test('sync_flow: serviço novo no fluxo vira blocos nos pavimentos do lançamento, ligados como no lançamento', () => {
  const data = launched();
  const PIN: FlowService = {
    id: 'f-pin',
    name: 'Pintura',
    color: '#7c3aed',
    durationDays: 5,
    predecessors: [{ serviceId: 'f-con', lagDays: 0 }],
  };
  const f = flow([EST, ALV, CON, PIN], 2);
  assert.ok(flowChangedSince(f, data.launches));
  const m = sync(data, f);
  assert.equal(m.insert.services.length, 1);
  assert.equal(m.insert.activities.length, 3);
  // Regra 10: a linha de base automática antes.
  assert.equal(m.insert.baselines.length, 1);
  assert.match(m.insert.baselines[0].name, /^Antes de atualizar pelo fluxo Residencial 03\/12\/2026/);
  // O lançamento passa a ter a revisão 2 e a foto nova; os blocos novos levam o id do lançamento.
  assert.equal(m.update.launches[0].params.flowRevision, 2);
  assert.equal(m.update.launches[0].activityCount, 12);
  assert.ok(m.insert.activities.every(a => a.launchId === data.launches[0].id));
  const after = apply(data, m);
  // Pintura em P1 começa no dia útil seguinte ao fim do Contrapiso de P1.
  const conP1 = block(after, 'Contrapiso', 'l1');
  const pinP1 = block(after, 'Pintura', 'l1');
  assert.ok(pinP1.start > conP1.start);
  assert.ok(linksOf(after).includes('Contrapiso@l1>Pintura@l1+0'));
  assert.ok(linksOf(after, 'crew').includes('Pintura@l1>Pintura@l2+0'));
  assert.equal(m.summary?.added, 3);
  assert.deepEqual(flowSyncLines(plan(data, f).report), ['Pintura: 3 blocos novos']);
  // Depois de gravar, o fluxo não pede mais atualização.
  assert.equal(flowChangedSince(f, after.launches), false);
  assert.throws(() => sync(after, f), { message: 'A Linha de Balanço já está igual ao fluxo Residencial.' });
});

test('sync_flow: duração nova vai para os blocos não iniciados; ajustado à mão e iniciado ficam; sucessoras andam', () => {
  let data = launched();
  const manual = block(data, 'Alvenaria', 'l2');
  const started = block(data, 'Alvenaria', 'l3');
  data = {
    ...data,
    activities: data.activities.map(a =>
      a.id === manual.id ? { ...a, durationDays: 15 } : a.id === started.id ? { ...a, actualStart: a.start } : a,
    ),
  };
  const f = flow([EST, { ...ALV, durationDays: 12 }, CON], 2);
  const p = plan(data, f);
  assert.deepEqual(p.report.durations, [{ name: 'Alvenaria', to: 12, blocks: 1, keptStarted: 1 }]);
  const m = sync(data, f);
  const after = apply(data, m);
  assert.equal(block(after, 'Alvenaria', 'l1').durationDays, 12);
  assert.equal(block(after, 'Alvenaria', 'l2').durationDays, 15);
  assert.equal(block(after, 'Alvenaria', 'l3').durationDays, 10);
  // O Contrapiso de P1 começa depois do fim novo da Alvenaria de P1.
  assert.ok(block(after, 'Contrapiso', 'l1').start > block(data, 'Contrapiso', 'l1').start);
  assert.ok(p.report.pushed > 0);
});

test('sync_flow sem a foto (lançamento antigo): alinha a obra ao fluxo e usa a data da edição para perguntar', () => {
  let data = launched();
  data = {
    ...data,
    launches: data.launches.map(l => ({
      ...l,
      params: { ...l.params, flowRevision: undefined, flowServices: undefined },
      launchedAt: OLD,
    })),
  };
  const manual = block(data, 'Alvenaria', 'l2');
  data = { ...data, activities: data.activities.map(a => (a.id === manual.id ? { ...a, durationDays: 15 } : a)) };
  const same = flow([EST, ALV, CON], 1);
  // Fluxo editado antes do lançamento não pede nada; editado depois, pede.
  assert.equal(flowChangedSince({ ...same, updatedAt: '2026-10-01T00:00:00.000Z' }, data.launches), false);
  assert.equal(flowChangedSince({ ...same, updatedAt: NOW }, data.launches), true);
  // Sem a foto, o bloco ajustado à mão volta à duração do fluxo (a pergunta mostra antes).
  const p = plan(data, same);
  assert.deepEqual(p.report.durations, [{ name: 'Alvenaria', to: 10, blocks: 1, keptStarted: 0 }]);
});

test('sync_flow: espera alterada, predecessora tirada e predecessora nova no mesmo pavimento', () => {
  const data = launched();
  const f = flow([EST, ALV, { ...CON, predecessors: [{ serviceId: 'f-est', lagDays: 2 }] }], 2);
  const after = apply(data, sync(data, f));
  const fs = linksOf(after);
  for (const l of ['l1', 'l2', 'l3']) {
    assert.ok(fs.includes(`Estrutura@${l}>Contrapiso@${l}+2`), l);
    assert.ok(!fs.some(x => x.startsWith(`Alvenaria@${l}>Contrapiso@${l}`)), l);
  }
  const lag = flow([EST, { ...ALV, predecessors: [{ serviceId: 'f-est', lagDays: 8 }] }, CON], 2);
  const p = plan(data, lag);
  assert.deepEqual(p.report.links, { added: 0, updated: 3, retyped: 0, removed: 0, cycles: 0 });
  // Ligação tirada à mão na obra, com a foto: não volta.
  const cut = data.dependencies.find(d => d.kind === 'fs' && d.successorId === block(data, 'Alvenaria', 'l1').id)!;
  const withoutCut = { ...data, dependencies: data.dependencies.filter(d => d.id !== cut.id) };
  assert.equal(plan(withoutCut, lag).report.links.added, 0);
});

test('sync_flow: ligação nova que fecharia um ciclo com uma ligação feita à mão fica de fora', () => {
  // O Contrapiso nasce só depois da Estrutura; à mão, alguém ligou Contrapiso P1 → Alvenaria P1.
  const afterStructure = { ...CON, predecessors: [{ serviceId: 'f-est', lagDays: 0 }] };
  let data = launched([EST, ALV, afterStructure]);
  data = {
    ...data,
    dependencies: [
      ...data.dependencies,
      {
        id: 'manual',
        workId: W,
        predecessorId: block(data, 'Contrapiso', 'l1').id,
        successorId: block(data, 'Alvenaria', 'l1').id,
        lagDays: 0,
        kind: 'fs',
        createdAt: OLD,
      },
    ],
  };
  // O fluxo passa a pedir Alvenaria → Contrapiso: em P1 fecharia o ciclo; em P2 e P3 liga.
  const f = flow([EST, ALV, { ...afterStructure, predecessors: [...afterStructure.predecessors, { serviceId: 'f-alv', lagDays: 0 }] }], 2);
  const p = plan(data, f);
  assert.deepEqual(p.report.links, { added: 2, updated: 0, retyped: 0, removed: 0, cycles: 1 });
  assert.ok(flowSyncLines(p.report).some(line => /fecharia um ciclo/.test(line)));
});

test('sync_flow: serviço renomeado no fluxo renomeia o pacote, sem blocos novos', () => {
  const data = launched();
  const f = flow([EST, { ...ALV, name: 'Alvenaria de vedação' }, CON], 2);
  const m = sync(data, f);
  assert.equal(m.insert.activities.length, 0);
  assert.equal(m.update.services.length, 1);
  assert.equal(m.update.services[0].name, 'Alvenaria de vedação');
  assert.deepEqual(plan(data, f).report.renamed, [{ from: 'Alvenaria', to: 'Alvenaria de vedação' }]);
});

test('sync_flow: serviço que saiu do fluxo fica, a não ser que se peça para excluir; medido nunca sai', () => {
  let data = launched();
  const measured = block(data, 'Contrapiso', 'l1');
  data = {
    ...data,
    items: [
      {
        id: 'i1',
        workId: W,
        measurementId: 'm1',
        activityId: measured.id,
        value: 10,
        createdAt: OLD,
        updatedAt: OLD,
      } as LobData['items'][number],
    ],
  };
  // Ao tirar o Contrapiso, a Alvenaria fica sem sucessora: o fluxo continua válido com dois serviços.
  const f = flow([EST, ALV], 2);
  const kept = plan(data, f);
  assert.deepEqual(kept.report.dropped, [{ name: 'Contrapiso', blocks: 3, removable: 2 }]);
  assert.equal(kept.empty, true);
  assert.throws(() => sync(data, f), { message: 'A Linha de Balanço já está igual ao fluxo Residencial.' });
  const m = sync(data, f, true);
  assert.equal(m.delete.activities.length, 2);
  assert.ok(!m.delete.activities.includes(measured.id));
  // As ligações dos excluídos saem junto.
  const after = apply(data, m);
  assert.ok(
    after.dependencies.every(
      d => after.activities.some(a => a.id === d.predecessorId) && after.activities.some(a => a.id === d.successorId),
    ),
  );
  assert.equal(m.summary?.removed, 2);
});

test('sync_flow: fluxo não lançado na obra é recusado; o pedido é lido com removeDropped falso por padrão', () => {
  const data = { ...launched(), launches: [] };
  assert.throws(() => sync(data, flow([EST, ALV, CON], 2)), { message: 'O fluxo Residencial não foi lançado nesta obra.' });
  assert.deepEqual(parseLobCommand({ type: 'sync_flow', workId: W, flowId: 'flow-1' }), {
    type: 'sync_flow',
    workId: W,
    flowId: 'flow-1',
    removeDropped: false,
  });
  assert.throws(() => parseLobCommand({ type: 'sync_flow', workId: W }), { message: 'Fluxo não informado.' });
});

test('histórico: a atualização pelo fluxo aparece com os números', () => {
  const data = launched();
  const PIN: FlowService = {
    id: 'f-pin',
    name: 'Pintura',
    color: '#7c3aed',
    durationDays: 5,
    predecessors: [{ serviceId: 'f-con', lagDays: 0 }],
  };
  const command = { type: 'sync_flow', workId: W, flowId: 'flow-1', removeDropped: false } as const;
  const m = planLobCommand(data, command, ctx(), { flow: flow([EST, ALV, CON, PIN], 2) });
  const record = buildLobHistoryEntry(data, command, m, { actorId: 'u1', now: NOW, newId: () => 'h1' })!;
  const names = { services: new Map(), locals: new Map(), activities: new Map(), authors: new Map() };
  assert.match(
    describeLobHistory(record, names).text,
    /^Atualizou a Linha de Balanço pelo fluxo Residencial \(3 blocos novos.*linha de base automática/,
  );
});

// ─── Atividade padrão do serviço (cronograma de suprimentos, 15/12/2026, regra 11) ──────────────────

const std = (service: FlowService, standardActivityId: string): FlowService => ({ ...service, standardActivityId });

test('launch_flow guarda a atividade padrão de cada serviço na foto do lançamento', () => {
  const data = launched([std(EST, 'ap-estrutura-de-concreto'), ALV, CON]);
  assert.deepEqual(
    data.launches[0].params.flowServices?.map(s => [s.id, s.standardActivityId]),
    [
      ['f-est', 'ap-estrutura-de-concreto'],
      ['f-alv', undefined],
      ['f-con', undefined],
    ],
  );
  // A Linha de Balanço não leva a atividade: os pacotes nascem como sempre.
  assert.deepEqual(
    data.services.map(s => s.name),
    ['Estrutura', 'Alvenaria', 'Contrapiso'],
  );
});

test('sync_flow: mudar só a atividade padrão não é mudança do fluxo para a obra', () => {
  const data = launched();
  const f = flow([std(EST, 'ap-estrutura-de-concreto'), std(ALV, 'ap-alvenaria'), CON], 2);
  // A revisão subiu, mas a conta não tem nada a fazer: a tela não pergunta e o servidor recusa.
  assert.ok(flowChangedSince(f, data.launches));
  const p = plan(data, f);
  assert.equal(p.empty, true);
  assert.deepEqual(flowSyncLines(p.report), []);
  assert.throws(() => sync(data, f), { message: 'A Linha de Balanço já está igual ao fluxo Residencial.' });
  // Trocar a atividade de um serviço que já tinha uma também não muda nada.
  const ligado = launched([std(EST, 'ap-estrutura-de-concreto'), ALV, CON]);
  assert.equal(plan(ligado, flow([std(EST, 'ap-contencao'), ALV, CON], 2)).empty, true);
  assert.equal(plan(ligado, flow([EST, ALV, CON], 2)).empty, true);
  // Lançamento antigo, sem a foto: a obra já igual ao fluxo segue sem nada a mudar.
  const antigo = {
    ...data,
    launches: data.launches.map(l => ({ ...l, params: { ...l.params, flowRevision: undefined, flowServices: undefined } })),
  };
  assert.equal(plan(antigo, f).empty, true);
});

test('sync_flow com mudança de verdade leva a atividade padrão na foto nova, sem mexer no pacote por ela', () => {
  const data = launched();
  const f = flow([std(EST, 'ap-estrutura-de-concreto'), { ...ALV, durationDays: 12 }, CON], 2);
  const m = sync(data, f);
  assert.equal(m.update.services.length, 0);
  assert.deepEqual(plan(data, f).report.restyled, []);
  const snapshot = m.update.launches[0].params.flowServices!;
  assert.equal(snapshot.find(s => s.id === 'f-est')?.standardActivityId, 'ap-estrutura-de-concreto');
  assert.equal(m.update.launches[0].params.flowRevision, 2);
});

test('flowChangeTouchesLob: o editor do fluxo só oferece "Atualizar a Linha de Balanço" quando muda algo além da atividade', () => {
  const doc = (services: FlowService[], over: Partial<ServiceFlow> = {}) => ({
    name: 'Residencial',
    direction: 'bottom_up' as const,
    services,
    ...over,
  });
  const before = doc([EST, ALV, CON]);
  assert.equal(flowChangeTouchesLob(before, doc([std(EST, 'ap-estrutura-de-concreto'), ALV, CON])), false);
  assert.equal(flowChangeTouchesLob(doc([std(EST, 'a')]), doc([std(EST, 'b')])), false);
  // Campo ausente e indefinido são a mesma coisa.
  assert.equal(flowChangeTouchesLob(before, doc([{ ...EST, standardActivityId: undefined }, ALV, CON])), false);
  assert.equal(flowChangeTouchesLob(before, doc([EST, { ...ALV, durationDays: 12 }, CON])), true);
  assert.equal(flowChangeTouchesLob(before, doc([std(EST, 'a'), { ...ALV, name: 'Alvenaria de vedação' }, CON])), true);
  assert.equal(flowChangeTouchesLob(before, doc([EST, ALV, CON], { name: 'Residencial 2' })), true);
  assert.equal(flowChangeTouchesLob(before, doc([EST, ALV, CON], { direction: 'top_down' })), true);
  // A cópia sem a atividade não mexe no fluxo original.
  const original = [std(EST, 'ap-estrutura-de-concreto')];
  assert.deepEqual(withoutStandardActivity(original), [EST]);
  assert.equal(original[0].standardActivityId, 'ap-estrutura-de-concreto');
});

// ─── Tipo da ligação (16/12/2026, pedido da Giovanna, regras 21 e 22 do modelo; regra 12 da conta) ──────────

/** As ligações "fs" com o tipo: "Estrutura@l1>Alvenaria@l1:II+5". */
const typedLinks = (data: LobData) =>
  data.dependencies
    .filter(d => d.kind === 'fs')
    .map(d => {
      const name = (id: string) => {
        const a = data.activities.find(x => x.id === id)!;
        return `${data.services.find(s => s.id === a.serviceId)!.name}@${a.localId}`;
      };
      return `${name(d.predecessorId)}>${name(d.successorId)}:${linkTypeOf(d)}+${d.lagDays}`;
    })
    .sort();

test('sync_flow: trocar o tipo da predecessora no fluxo troca o tipo das ligações do mesmo local', () => {
  const data = launched();
  const f = flow([EST, { ...ALV, predecessors: [{ serviceId: 'f-est', lagDays: 5, type: 'II' }] }, CON], 2);
  assert.ok(flowChangeTouchesLob({ name: 'Residencial', direction: 'bottom_up', services: [EST, ALV, CON] }, f));
  const p = plan(data, f);
  assert.deepEqual(p.report.links, { added: 0, updated: 3, retyped: 3, removed: 0, cycles: 0 });
  assert.deepEqual(flowSyncLines(p.report), ['Predecessoras: 3 ligações com tipo trocado']);
  const after = apply(data, sync(data, f));
  for (const l of ['l1', 'l2', 'l3']) assert.ok(typedLinks(after).includes(`Estrutura@${l}>Alvenaria@${l}:II+5`), l);
  // II+5 deixa a Alvenaria começar antes, mas a cascata não puxa: as datas ficam (regra 9).
  assert.equal(block(after, 'Alvenaria', 'l1').start, block(data, 'Alvenaria', 'l1').start);
});

test('sync_flow: o mínimo do tipo novo empurra pela regra única (II+20 sobre 10 dias = TI+10)', () => {
  const data = launched();
  const f = flow([EST, { ...ALV, predecessors: [{ serviceId: 'f-est', lagDays: 20, type: 'II' }] }, CON], 2);
  const p = plan(data, f);
  assert.deepEqual(p.report.links, { added: 0, updated: 3, retyped: 3, removed: 0, cycles: 0 });
  const after = apply(data, sync(data, f));
  // Estrutura de 10 dias: II+20 = início + 20 dias úteis = o fim exclusivo + 10; antes era TI+5.
  const est = block(after, 'Estrutura', 'l1');
  assert.equal(block(after, 'Alvenaria', 'l1').start, addWorkdays(est.start, 20));
  assert.equal(block(after, 'Alvenaria', 'l1').start, addWorkdays(block(data, 'Alvenaria', 'l1').start, 5));
  assert.ok(p.report.pushed > 0);
});

test('sync_flow: fluxo e ligações de antes da migração 0079 (sem tipo) não são mudança; tipo trocado à mão fica', () => {
  // As ligações gravadas antes da 0079 voltam sem o campo; a foto e o fluxo antigos também não têm o tipo.
  const data = launched();
  const legacy = { ...data, dependencies: data.dependencies.map(({ type: _type, ...d }) => d) };
  assert.equal(plan(legacy, flow([EST, ALV, CON], 2)).empty, true);
  const noSnapshot = {
    ...legacy,
    launches: legacy.launches.map(l => ({ ...l, params: { ...l.params, flowRevision: undefined, flowServices: undefined } })),
  };
  assert.equal(plan(noSnapshot, flow([EST, ALV, CON], 2)).empty, true);
  // Tipo TI por extenso e ausente são a mesma coisa para o aviso do editor.
  const before = { name: 'Residencial', direction: 'bottom_up' as const, services: [EST, ALV, CON] };
  const explicit = { ...before, services: [EST, { ...ALV, predecessors: [{ serviceId: 'f-est', lagDays: 5, type: 'TI' as const }] }, CON] };
  assert.equal(flowChangeTouchesLob(before, explicit), false);

  // À mão, a ligação de P1 virou TT. O fluxo muda só a espera: ela ganha a espera nova e fica TT.
  const manual = block(data, 'Alvenaria', 'l1');
  const edited = {
    ...data,
    dependencies: data.dependencies.map(d => (d.kind === 'fs' && d.successorId === manual.id ? { ...d, type: 'TT' as const } : d)),
  };
  const lag = flow([EST, { ...ALV, predecessors: [{ serviceId: 'f-est', lagDays: 8 }] }, CON], 2);
  const afterLag = apply(edited, sync(edited, lag));
  assert.ok(typedLinks(afterLag).includes('Estrutura@l1>Alvenaria@l1:TT+8'));
  assert.ok(typedLinks(afterLag).includes('Estrutura@l2>Alvenaria@l2:TI+8'));
  // O fluxo troca o tipo para II: a ligação mudada à mão não estava como o fluxo era e fica TT.
  const typed = flow([EST, { ...ALV, predecessors: [{ serviceId: 'f-est', lagDays: 5, type: 'II' }] }, CON], 2);
  const p = plan(edited, typed);
  assert.equal(p.report.links.retyped, 2);
  const afterType = apply(edited, sync(edited, typed));
  assert.ok(typedLinks(afterType).includes('Estrutura@l1>Alvenaria@l1:TT+5'));
  assert.ok(typedLinks(afterType).includes('Estrutura@l3>Alvenaria@l3:II+5'));
});

test('sync_flow: predecessora nova no fluxo nasce com o tipo; lançamento sem foto alinha o tipo ao fluxo', () => {
  const data = launched();
  const f = flow([EST, ALV, { ...CON, predecessors: [...CON.predecessors, { serviceId: 'f-est', lagDays: 0, type: 'TT' }] }], 2);
  const after = apply(data, sync(data, f));
  for (const l of ['l1', 'l2', 'l3']) assert.ok(typedLinks(after).includes(`Estrutura@${l}>Contrapiso@${l}:TT+0`), l);
  const noSnapshot = {
    ...data,
    launches: data.launches.map(l => ({ ...l, params: { ...l.params, flowRevision: undefined, flowServices: undefined } })),
  };
  const typed = flow([EST, { ...ALV, predecessors: [{ serviceId: 'f-est', lagDays: 5, type: 'II' }] }, CON], 2);
  assert.equal(plan(noSnapshot, typed).report.links.retyped, 3);
});

test('sync_flow de um lançamento "depois de um serviço" sem data (16/12/2026): os blocos novos entram e o serviço predecessor continua valendo', () => {
  // A obra já tinha Fundação em P1 a P3; o fluxo foi lançado depois dela, sem "Não antes de".
  const base: LobData = {
    ...emptyLobData(),
    locals: ['P1', 'P2', 'P3'].map((name, i) => ({ id: `l${i + 1}`, workId: W, name, orderIndex: i, createdAt: OLD, updatedAt: OLD })),
    services: [{ id: 'svc-fun', workId: W, name: 'Fundação', color: '#336699', orderIndex: 0, createdAt: OLD, updatedAt: OLD }],
    activities: ['l1', 'l2', 'l3'].map((localId, i) => ({
      id: `fun${i + 1}`,
      workId: W,
      serviceId: 'svc-fun',
      localId,
      start: ['2027-01-04', '2027-01-11', '2027-01-18'][i],
      durationDays: 5,
      createdAt: OLD,
      updatedAt: OLD,
    })),
  };
  const command = parseLobCommand({
    type: 'launch_flow',
    workId: W,
    flowId: 'flow-1',
    params: {
      localIds: ['l1', 'l2', 'l3'],
      after: { serviceId: 'svc-fun', localOffset: 0, lagDays: 0 },
      direction: 'bottom_up',
      rhythm: { kind: 'continuous' },
    },
  });
  const data = apply(base, planLobCommand(base, command, ctx(), { flow: flow([EST, ALV]) }));
  assert.equal(data.launches[0].params.start, undefined);
  assert.equal(block(data, 'Estrutura', 'l1').start, '2027-01-11');
  const changed = flow([EST, ALV, CON], 2);
  const synced = apply(data, sync(data, changed));
  assert.equal(synced.activities.filter(a => a.serviceId === serviceId(synced, 'Contrapiso')).length, 3);
});
