/** Atualizar a Linha de Balanço pelo fluxo (03/12/2026, pedido do usuário: "ao mudar o fluxo, quero que o
 * sistema automaticamente pergunte se pode atualizar na linha de balanço"). Até aqui, valia a regra 12 dos
 * fluxos: depois de lançado, a obra não mudava quando o fluxo mudava. Agora a tela pergunta, e esta conta
 * diz o que muda em cada lançamento do fluxo na obra.
 *
 * Função pura, usada pelo servidor (comando `sync_flow`) e pela tela (a pergunta mostra os números antes
 * de gravar), para as duas mostrarem e gravarem a mesma coisa.
 *
 * Regras:
 * 1. Atua em todos os lançamentos do fluxo na obra, cada um com os locais, o sentido e o ritmo dele.
 * 2. Serviço novo no fluxo: blocos novos nos locais do lançamento, ligados como no lançamento (predecessoras
 *    no mesmo local e a equipe seguindo de um local ao outro), nunca antes de hoje.
 * 3. O lançamento guarda os serviços do fluxo como estavam (`flowServices`). Com essa foto, só vai para a
 *    obra o que mudou no FLUXO desde então: o ajuste feito à mão na Linha de Balanço fica. Lançamento antigo,
 *    sem a foto, alinha a obra ao fluxo (a pergunta mostra cada mudança antes).
 * 4. Duração: muda nos blocos não iniciados do serviço; bloco iniciado fica como está.
 * 5. Predecessora nova ou espera alterada: liga (ou acerta a espera) os blocos do mesmo local. Ligação que
 *    fecharia um ciclo com as feitas à mão fica de fora, e a pergunta avisa.
 * 6. Predecessora tirada do fluxo: a ligação sai dos blocos do mesmo local.
 * 7. Serviço renomeado (só com a foto da regra 3): o pacote da obra troca de nome; cor, equipe e unidade
 *    seguem o fluxo quando o pacote ainda estava como o fluxo era.
 * 8. Serviço que saiu do fluxo: os blocos ficam, a não ser que a pessoa marque para excluir; bloco iniciado
 *    ou medido nunca é excluído.
 * 9. As sucessoras andam em cascata (só para frente); duração que diminuiu abre folga, e "Remover folgas"
 *    a fecha.
 * 10. Antes de gravar, a linha de base automática "Antes de atualizar pelo fluxo <nome> <data>".
 * 11. A atividade padrão do serviço (`standardActivityId`, cronograma de suprimentos, 15/12/2026) não é mudança do
 *     fluxo para a obra: a conta não a lê, a mudança só dela dá plano vazio e a pergunta não aparece; o editor do
 *     fluxo só oferece "Atualizar a Linha de Balanço" quando a gravação mudou outra coisa (`flowChangeTouchesLob`).
 *     A foto do lançamento leva a atividade junto com o resto, sem efeito na conta.
 * 12. Tipo da ligação (16/12/2026, pedido da Giovanna, regras 21 e 22 do modelo): trocar o tipo de uma predecessora
 *     no fluxo (TI, II, TT, IT) é mudança, como a espera (regra 5): a ligação dos blocos do mesmo local troca de
 *     tipo, e a cascata (`cascade`, pela regra única `linkMinimumStart`) acerta o mínimo. Com a foto, o tipo e a
 *     espera contam cada um por si: só vai o que mudou no fluxo, e só onde a ligação ainda estava como o fluxo
 *     era (o tipo trocado à mão fica). Fluxo e foto de antes da migração 0079 não têm o tipo, que vale TI: nada
 *     muda por eles. O marco (serviço de marco da obra) fica com duração zero mesmo que o fluxo traga outra. */
import {
  cascade,
  LobError,
  linkTypeOf,
  normalizeName,
  planLaunch,
  wouldCycle,
  type FlowService,
  type LobActivity,
  type LobData,
  type LobDependency,
  type LobId,
  type LobLaunch,
  type LobLinkType,
  type LobService,
  type LocalDate,
  type ServiceFlow,
  type ServiceFlowDocument,
} from './lob';
import { isStartedActivity } from './lob-package';

const fail = (message: string): never => {
  throw new LobError(message);
};

export interface FlowSyncInput {
  workId: LobId;
  flow: Pick<ServiceFlow, 'id' | 'name' | 'direction' | 'services' | 'revision'>;
  data: Pick<LobData, 'locals' | 'services' | 'activities' | 'dependencies' | 'launches' | 'items' | 'calendar'>;
  today: LocalDate;
  now: string;
  newId: () => string;
  /** Regra 8: excluir os blocos não iniciados e não medidos dos serviços que saíram do fluxo. */
  removeDropped?: boolean;
}

export interface FlowSyncReport {
  /** Regra 2: blocos novos, por serviço. */
  added: { name: string; blocks: number }[];
  /** Regra 7. */
  renamed: { from: string; to: string }[];
  /** Regra 7: pacotes que trocaram cor, equipe ou unidade. */
  restyled: string[];
  /** Regra 4: duração nova, blocos alterados e blocos iniciados que ficaram. */
  durations: { name: string; to: number; blocks: number; keptStarted: number }[];
  /** `updated`: ligações acertadas (espera e/ou tipo); `retyped`: delas, as que trocaram de tipo (regra 12). */
  links: { added: number; updated: number; retyped: number; removed: number; cycles: number };
  /** Regra 9: blocos que já existiam e mudam de início pela cascata. */
  pushed: number;
  /** Regra 8: serviços fora do fluxo com blocos deste fluxo; `removable` = não iniciados e não medidos. */
  dropped: { name: string; blocks: number; removable: number }[];
  /** Blocos excluídos (com `removeDropped`). */
  removedBlocks: number;
}

export interface FlowSyncPlan {
  /** Lançamentos do fluxo na obra, com a revisão e a foto novas nos parâmetros. */
  launches: LobLaunch[];
  services: { insert: LobService[]; update: LobService[] };
  activities: { insert: LobActivity[]; update: LobActivity[]; delete: LobId[] };
  dependencies: { insert: LobDependency[]; update: LobDependency[]; delete: LobId[] };
  report: FlowSyncReport;
  /** Nada a mudar na obra (só a revisão dos lançamentos mudaria). */
  empty: boolean;
}

/** Lançamentos do fluxo nesta obra, do mais antigo ao mais novo. */
export const flowLaunches = (launches: LobLaunch[], flowId: LobId) =>
  launches.filter(l => l.flowId === flowId).sort((a, b) => a.launchedAt.localeCompare(b.launchedAt));

/** O fluxo mudou depois do último lançamento ou atualização nesta obra? Lançamento antigo, sem a revisão
 * guardada, compara a data da última edição do fluxo com a do lançamento. */
export function flowChangedSince(flow: Pick<ServiceFlow, 'id' | 'revision' | 'updatedAt'>, launches: LobLaunch[]): boolean {
  return flowLaunches(launches, flow.id).some(l =>
    typeof l.params.flowRevision === 'number' ? l.params.flowRevision < flow.revision : flow.updatedAt > l.launchedAt,
  );
}

/** Os serviços do fluxo sem a atividade padrão (regra 11): o que conta para a Linha de Balanço. */
export function withoutStandardActivity(services: readonly FlowService[]): FlowService[] {
  return services.map(service => {
    const copy = { ...service };
    delete copy.standardActivityId;
    return copy;
  });
}

/** Os serviços como contam para a obra: sem a atividade padrão (regra 11) e com o tipo TI igual a nenhum tipo
 * (regra 12: o fluxo gravado só leva o tipo quando não é TI; o rascunho do editor pode trazê-lo por extenso). */
function lobRelevant(services: readonly FlowService[]) {
  return withoutStandardActivity(services).map(s => ({
    ...s,
    predecessors: s.predecessors.map(p => (linkTypeOf(p) === 'TI' ? { serviceId: p.serviceId, lagDays: p.lagDays } : p)),
  }));
}

/** A gravação do fluxo mudou algo que vai para a obra? Mudar só a atividade padrão de serviços não muda (regra 11).
 * Nome e sentido do fluxo contam, como sempre contaram para o aviso do editor; o tipo da ligação conta (regra 12). */
export function flowChangeTouchesLob(
  before: Pick<ServiceFlowDocument, 'name' | 'direction' | 'services'>,
  after: Pick<ServiceFlowDocument, 'name' | 'direction' | 'services'>,
): boolean {
  return (
    before.name !== after.name ||
    before.direction !== after.direction ||
    JSON.stringify(lobRelevant(before.services)) !== JSON.stringify(lobRelevant(after.services))
  );
}

const pairKey = (pred: string, succ: string) => `${pred}>${succ}`;

export function planFlowSync(input: FlowSyncInput): FlowSyncPlan {
  const { workId, flow, data, today, now, newId } = input;
  const calendar = data.calendar;
  const launches = flowLaunches(data.launches, flow.id);
  if (!launches.length) fail(`O fluxo ${flow.name} não foi lançado nesta obra.`);
  const report: FlowSyncReport = {
    added: [],
    renamed: [],
    restyled: [],
    durations: [],
    links: { added: 0, updated: 0, retyped: 0, removed: 0, cycles: 0 },
    pushed: 0,
    dropped: [],
    removedBlocks: 0,
  };

  // Cópias de trabalho: cada passo enxerga o que os anteriores mudaram.
  const services = data.services.map(s => ({ ...s }));
  const serviceUpdates = new Map<LobId, LobService>();
  const insertedServices: LobService[] = [];
  const insertedActivities = new Map<LobId, LobActivity>();
  const insertedDeps: LobDependency[] = [];
  const updatedDeps = new Map<LobId, LobDependency>();
  const deletedDeps = new Set<LobId>();
  const durationOf = new Map<LobId, number>();
  const existingIds = new Set(data.activities.map(a => a.id));
  const localIds = new Set(data.locals.map(l => l.id));

  // A foto mais recente entre os lançamentos (regra 3); a de cada lançamento vale para ele.
  const snapshotOf = (launch: LobLaunch) => {
    const list = launch.params.flowServices;
    return Array.isArray(list) ? new Map(list.map(s => [s.id, s])) : undefined;
  };
  const latestSnapshot = [...launches].reverse().map(snapshotOf).find(Boolean);

  // Regra 7: nome, cor, equipe e unidade, pela foto (sem ela não há como saber o nome antigo).
  if (latestSnapshot) {
    const byName = new Map(services.map(s => [normalizeName(s.name), s]));
    for (const fs of flow.services) {
      const old = latestSnapshot.get(fs.id);
      if (!old) continue;
      const service = byName.get(normalizeName(old.name));
      if (!service) continue;
      const next = { ...service };
      if (old.name !== fs.name) {
        const taken = byName.get(normalizeName(fs.name));
        if (taken && taken.id !== service.id) continue;
        report.renamed.push({ from: service.name, to: fs.name });
        byName.delete(normalizeName(service.name));
        next.name = fs.name;
        byName.set(normalizeName(fs.name), next);
      }
      let restyled = false;
      if (old.color !== fs.color && service.color === old.color) {
        next.color = fs.color;
        restyled = true;
      }
      if ((old.team ?? '') !== (fs.team ?? '') && (service.team ?? '') === (old.team ?? '')) {
        next.team = fs.team || undefined;
        restyled = true;
      }
      if ((old.unit ?? '') !== (fs.unit ?? '') && (service.unit ?? '') === (old.unit ?? '')) {
        next.unit = fs.unit || undefined;
        restyled = true;
      }
      if (restyled) report.restyled.push(fs.name);
      if (next.name !== service.name || restyled) {
        next.updatedAt = now;
        Object.assign(service, next);
        serviceUpdates.set(service.id, service);
      }
    }
  }

  const activities = data.activities.map(a => ({ ...a }));
  let dependencies = data.dependencies.map(d => ({ ...d }));
  let serviceByName = new Map(services.map(s => [normalizeName(s.name), s]));
  const serviceOfFlow = (fs: FlowService) => serviceByName.get(normalizeName(fs.name));
  // O marco da obra inteira (local nulo) não é de lançamento nenhum: a chave dele nunca casa com um local.
  let blockAt = new Map(activities.map(a => [`${a.serviceId}|${a.localId}`, a]));
  const at = (serviceId: LobId, localId: LobId) => blockAt.get(`${serviceId}|${localId}`);
  const touched = new Set<LobId>();

  // Regra 4: duração.
  const durationReport = new Map<string, FlowSyncReport['durations'][number]>();
  for (const launch of launches) {
    const snapshot = snapshotOf(launch);
    for (const fs of flow.services) {
      const service = serviceOfFlow(fs);
      // O marco fica com duração zero (regra 12): o fluxo não leva duração para ele.
      if (!service || service.milestone) continue;
      const old = snapshot?.get(fs.id);
      // Com a foto, só quando a duração mudou no fluxo; o bloco ajustado à mão (diferente da antiga) fica.
      if (snapshot && (!old || old.durationDays === fs.durationDays)) continue;
      for (const localId of launch.params.localIds) {
        const block = at(service.id, localId);
        if (!block || touched.has(block.id)) continue;
        if (block.durationDays === fs.durationDays) continue;
        if (old && block.durationDays !== old.durationDays) continue;
        const entry = durationReport.get(service.id) ?? { name: service.name, to: fs.durationDays, blocks: 0, keptStarted: 0 };
        durationReport.set(service.id, entry);
        if (isStartedActivity(block)) {
          entry.keptStarted++;
          continue;
        }
        touched.add(block.id);
        block.durationDays = fs.durationDays;
        durationOf.set(block.id, fs.durationDays);
        entry.blocks++;
      }
    }
  }
  report.durations = [...durationReport.values()].filter(d => d.blocks || d.keptStarted);

  const launchedCount = new Map<LobId, number>();
  const addedByService = new Map<string, number>();

  // Regra 2: o lançamento de novo, com os parâmetros dele, cria só o que falta.
  for (const launch of launches) {
    const params = { ...launch.params, localIds: launch.params.localIds.filter(id => localIds.has(id)) };
    if (!params.localIds.length) continue;
    // Lançado "depois de um serviço" sem data (16/12/2026): a data é a de hoje, como para o lançamento já passado.
    const start = params.start && params.start > today ? params.start : today;
    // O serviço predecessor segue valendo enquanto existir na obra e não tiver virado serviço do fluxo.
    const afterService = params.after && services.find(s => s.id === params.after!.serviceId);
    const after =
      afterService && !flow.services.some(fs => normalizeName(fs.name) === normalizeName(afterService.name)) ? params.after : undefined;
    const plan = planLaunch({
      workId,
      flow,
      flowId: flow.id,
      locals: data.locals,
      params: { localIds: params.localIds, start, direction: params.direction, rhythm: params.rhythm, ...(after ? { after } : {}) },
      existing: { services, activities, dependencies, calendar },
      launchId: launch.id,
      now,
      newId,
    });
    services.push(...plan.services);
    insertedServices.push(...plan.services);
    activities.push(...plan.activities);
    for (const a of plan.activities) insertedActivities.set(a.id, a);
    dependencies.push(...plan.dependencies);
    insertedDeps.push(...plan.dependencies);
    launchedCount.set(launch.id, plan.activities.length);
    const nameOf = new Map(services.map(s => [s.id, s.name]));
    for (const a of plan.activities) {
      const name = nameOf.get(a.serviceId) ?? '';
      addedByService.set(name, (addedByService.get(name) ?? 0) + 1);
    }
  }
  report.added = [...addedByService].map(([name, blocks]) => ({ name, blocks }));
  // Os blocos e pacotes novos entram no índice das ligações.
  serviceByName = new Map(services.map(s => [normalizeName(s.name), s]));
  blockAt = new Map(activities.map(a => [`${a.serviceId}|${a.localId}`, a]));

  // Regras 5 e 6: ligações do mesmo local.
  const depByPair = () => new Map(dependencies.map(d => [pairKey(d.predecessorId, d.successorId), d]));
  const pairs = depByPair();
  const flowById = new Map(flow.services.map(s => [s.id, s]));
  for (const launch of launches) {
    const snapshot = snapshotOf(launch);
    for (const fs of flow.services) {
      const succService = serviceOfFlow(fs);
      if (!succService) continue;
      for (const p of fs.predecessors) {
        const predFlow = flowById.get(p.serviceId);
        const predService = predFlow && serviceOfFlow(predFlow);
        if (!predService) continue;
        const oldLink = snapshot?.get(fs.id)?.predecessors.find(o => o.serviceId === p.serviceId);
        const type: LobLinkType = linkTypeOf(p);
        for (const localId of launch.params.localIds) {
          const pred = at(predService.id, localId);
          const succ = at(succService.id, localId);
          if (!pred || !succ) continue;
          const existing = pairs.get(pairKey(pred.id, succ.id));
          if (existing) {
            if (existing.kind !== 'fs' || deletedDeps.has(existing.id)) continue;
            // Espera e tipo, cada um por si (regras 5 e 12). Com a foto, só o que mudou no fluxo e só onde a ligação
            // ainda estava como o fluxo era; sem ela, a ligação se alinha ao fluxo.
            const lagWanted =
              existing.lagDays !== p.lagDays &&
              (!snapshot || (!!oldLink && oldLink.lagDays !== p.lagDays && existing.lagDays === oldLink.lagDays));
            const typeWanted =
              linkTypeOf(existing) !== type &&
              (!snapshot || (!!oldLink && linkTypeOf(oldLink) !== type && linkTypeOf(existing) === linkTypeOf(oldLink)));
            if (!lagWanted && !typeWanted) continue;
            const next: LobDependency = {
              ...existing,
              lagDays: lagWanted ? p.lagDays : existing.lagDays,
              type: typeWanted ? type : linkTypeOf(existing),
            };
            dependencies = dependencies.map(d => (d.id === next.id ? next : d));
            pairs.set(pairKey(pred.id, succ.id), next);
            updatedDeps.set(next.id, next);
            report.links.updated++;
            if (typeWanted) report.links.retyped++;
            continue;
          }
          // Com a foto, a ligação que já era do fluxo e não está na obra foi tirada à mão: fica de fora.
          if (snapshot && oldLink) continue;
          if (wouldCycle(dependencies, pred.id, succ.id)) {
            report.links.cycles++;
            continue;
          }
          const dependency: LobDependency = {
            id: newId(),
            workId,
            predecessorId: pred.id,
            successorId: succ.id,
            lagDays: p.lagDays,
            kind: 'fs',
            type,
            createdAt: now,
          };
          dependencies.push(dependency);
          insertedDeps.push(dependency);
          pairs.set(pairKey(pred.id, succ.id), dependency);
          report.links.added++;
        }
      }
    }
  }

  // Regra 6: predecessoras que saíram do fluxo.
  const flowPairs = new Set<string>();
  for (const fs of flow.services) {
    const succ = serviceOfFlow(fs);
    for (const p of fs.predecessors) {
      const predFlow = flowById.get(p.serviceId);
      const pred = predFlow && serviceOfFlow(predFlow);
      if (succ && pred) flowPairs.add(pairKey(pred.id, succ.id));
    }
  }
  const flowServiceIds = new Set(
    flow.services
      .map(serviceOfFlow)
      .filter((s): s is LobService => !!s)
      .map(s => s.id),
  );
  const activityById = new Map(activities.map(a => [a.id, a]));
  for (const launch of launches) {
    const snapshot = snapshotOf(launch);
    const chosen = new Set(launch.params.localIds);
    // Pares (serviço da obra → serviço da obra) que o fluxo tinha e não tem mais. Com a foto, pelos ids do
    // fluxo; sem ela, toda ligação "termina → começa" entre dois blocos deste lançamento no mesmo local
    // que o fluxo não pede mais (o lançamento só cria ligação de predecessora do fluxo).
    let gone: Set<string> | undefined;
    if (snapshot) {
      gone = new Set();
      for (const old of snapshot.values()) {
        const current = flowById.get(old.id);
        const succ = current && serviceOfFlow(current);
        if (!succ) continue;
        for (const p of old.predecessors) {
          if (current.predecessors.some(q => q.serviceId === p.serviceId)) continue;
          const predFlow = flowById.get(p.serviceId);
          const pred = predFlow && serviceOfFlow(predFlow);
          if (pred) gone.add(pairKey(pred.id, succ.id));
        }
      }
      if (!gone.size) continue;
    }
    for (const d of dependencies) {
      if (d.kind !== 'fs' || deletedDeps.has(d.id)) continue;
      const pred = activityById.get(d.predecessorId);
      const succ = activityById.get(d.successorId);
      // O marco da obra inteira (local nulo) não é de lançamento: as ligações dele ficam.
      if (!pred || !succ || pred.localId === null || pred.localId !== succ.localId || !chosen.has(pred.localId)) continue;
      const servicePair = pairKey(pred.serviceId, succ.serviceId);
      if (gone) {
        if (!gone.has(servicePair)) continue;
      } else {
        if (pred.launchId !== launch.id || succ.launchId !== launch.id) continue;
        if (!flowServiceIds.has(pred.serviceId) || !flowServiceIds.has(succ.serviceId) || flowPairs.has(servicePair)) continue;
      }
      deletedDeps.add(d.id);
      report.links.removed++;
    }
  }

  // Regra 8: serviços que saíram do fluxo, com blocos lançados por ele.
  const launchIds = new Set(launches.map(l => l.id));
  const measured = new Set(data.items.map(i => i.activityId));
  const deletedActivities = new Set<LobId>();
  const droppedByService = new Map<LobId, FlowSyncReport['dropped'][number]>();
  for (const a of activities) {
    if (!a.launchId || !launchIds.has(a.launchId) || flowServiceIds.has(a.serviceId)) continue;
    const service = services.find(s => s.id === a.serviceId);
    const entry = droppedByService.get(a.serviceId) ?? { name: service?.name ?? 'Serviço', blocks: 0, removable: 0 };
    droppedByService.set(a.serviceId, entry);
    entry.blocks++;
    if (isStartedActivity(a) || measured.has(a.id)) continue;
    entry.removable++;
    if (input.removeDropped) deletedActivities.add(a.id);
  }
  report.dropped = [...droppedByService.values()];
  report.removedBlocks = deletedActivities.size;
  if (deletedActivities.size)
    for (const d of dependencies) if (deletedActivities.has(d.predecessorId) || deletedActivities.has(d.successorId)) deletedDeps.add(d.id);

  // Regra 9: cascata sobre o resultado.
  const finalActivities = activities.filter(a => !deletedActivities.has(a.id));
  const finalDeps = dependencies.filter(d => !deletedDeps.has(d.id));
  const startOf = new Map<LobId, LocalDate>();
  for (const a of cascade(finalActivities, finalDeps, calendar)) {
    const inserted = insertedActivities.get(a.id);
    if (inserted) inserted.start = a.start;
    else startOf.set(a.id, a.start);
  }
  report.pushed = startOf.size;

  const original = new Map(data.activities.map(a => [a.id, a]));
  const updatedActivities: LobActivity[] = [];
  for (const id of new Set([...durationOf.keys(), ...startOf.keys()])) {
    if (deletedActivities.has(id) || !existingIds.has(id)) continue;
    const before = original.get(id)!;
    updatedActivities.push({
      ...before,
      start: startOf.get(id) ?? before.start,
      durationDays: durationOf.get(id) ?? before.durationDays,
      updatedAt: now,
    });
  }

  const insertedDepIds = new Set(insertedDeps.map(d => d.id));
  const plan: FlowSyncPlan = {
    launches: launches.map(l => ({
      ...l,
      params: { ...l.params, flowRevision: flow.revision, flowServices: flow.services },
      activityCount: l.activityCount + (launchedCount.get(l.id) ?? 0),
    })),
    services: { insert: insertedServices, update: [...serviceUpdates.values()] },
    activities: { insert: [...insertedActivities.values()], update: updatedActivities, delete: [...deletedActivities] },
    dependencies: {
      insert: insertedDeps.filter(d => !deletedDeps.has(d.id)),
      update: [...updatedDeps.values()].filter(d => !deletedDeps.has(d.id)),
      delete: [...deletedDeps].filter(id => !insertedDepIds.has(id)),
    },
    report,
    empty: false,
  };
  plan.empty =
    !plan.services.insert.length &&
    !plan.services.update.length &&
    !plan.activities.insert.length &&
    !plan.activities.update.length &&
    !plan.activities.delete.length &&
    !plan.dependencies.insert.length &&
    !plan.dependencies.update.length &&
    !plan.dependencies.delete.length;
  return plan;
}

/** O que muda, em frases curtas, para a pergunta da tela e a resposta depois de gravar. */
export function flowSyncLines(report: FlowSyncReport): string[] {
  const lines: string[] = [];
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  for (const a of report.added) lines.push(`${a.name}: ${n(a.blocks, 'bloco novo', 'blocos novos')}`);
  for (const r of report.renamed) lines.push(`${r.from} passa a se chamar ${r.to}`);
  if (report.restyled.length) lines.push(`Cor, equipe ou unidade seguem o fluxo em ${report.restyled.join(', ')}`);
  for (const d of report.durations) {
    const parts = [d.blocks ? `duração ${n(d.to, 'dia útil', 'dias úteis')} em ${n(d.blocks, 'bloco', 'blocos')}` : ''];
    if (d.keptStarted) parts.push(`${n(d.keptStarted, 'bloco iniciado fica', 'blocos iniciados ficam')} como está`);
    lines.push(`${d.name}: ${parts.filter(Boolean).join('; ')}`);
  }
  const { added, updated, retyped, removed, cycles } = report.links;
  // Regra 12: a ligação que trocou de tipo aparece à parte ("tipo trocado"); as demais acertadas mudaram a espera.
  const lagOnly = updated - retyped;
  const links = [
    added ? n(added, 'ligação nova', 'ligações novas') : '',
    lagOnly ? n(lagOnly, 'espera acertada', 'esperas acertadas') : '',
    retyped ? n(retyped, 'ligação com tipo trocado', 'ligações com tipo trocado') : '',
    removed ? n(removed, 'ligação removida', 'ligações removidas') : '',
  ].filter(Boolean);
  if (links.length) lines.push(`Predecessoras: ${links.join(', ')}`);
  if (cycles) lines.push(`${n(cycles, 'ligação fica', 'ligações ficam')} de fora porque fecharia um ciclo com as ligações feitas à mão`);
  if (report.pushed) lines.push(`${n(report.pushed, 'bloco muda', 'blocos mudam')} de data em cascata`);
  if (report.removedBlocks) lines.push(`${n(report.removedBlocks, 'bloco excluído', 'blocos excluídos')} de serviços que saíram do fluxo`);
  return lines;
}
