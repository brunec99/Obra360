/** Cenários da Linha de Balanço (16/12/2026, pedido da Giovanna; modelo aprovado "Cenários e mais na Linha de
 * Balanço", regras 1 a 8). Um cenário é uma cópia de trabalho do cronograma OFICIAL de uma obra, para testar um
 * "puxado", um sábado trabalhado ou outra sequência sem mexer no que os indicadores leem.
 *
 * O que o cenário guarda (`LobScenarioDocument`, jsonb em `lob_scenarios.document`, migração 0080): os blocos e as
 * ligações (todos, copiados na criação), os serviços e os lançamentos CRIADOS no cenário e o calendário do cenário.
 * Locais, medições, fotos, custos e linhas de base ficam só no oficial (regra 2) e o cenário os lê de lá, então o
 * avanço medido aparece no cenário, só para leitura (regra 1), e as datas reais do bloco vêm sempre do oficial.
 *
 * Nada aqui grava: `scenarioData` monta a obra vista pelo cenário (o MESMO planejador de comandos roda sobre ela) e
 * `planScenarioAdoption` diz o que "Adotar como oficial" leva ao oficial (regras 6 e 7). Puro: tela e servidor usam. */
import {
  activityFinish,
  cascade,
  lobSpan,
  normalizeName,
  workdayDelta,
  wouldCycle,
  type LobActivity,
  type LobCalendar,
  type LobCommand,
  type LobData,
  type LobDependency,
  type LobId,
  type LobLaunch,
  type LobService,
  type LocalDate,
} from './lob';
import { sameLobCalendar } from './lob-calendar';

export interface LobScenarioDocument {
  v: 1;
  activities: LobActivity[];
  dependencies: LobDependency[];
  /** Serviços criados no cenário (nova tarefa, marco, lançamento). Os do oficial vêm do oficial (nome e cor de hoje). */
  services: LobService[];
  /** Lançamentos de fluxo feitos no cenário. */
  launches: LobLaunch[];
  /** Calendário do cenário (regra 2: testar sábado trabalhado ou outro recesso). Ausente = segunda a sexta. */
  calendar?: LobCalendar;
}
export interface LobScenario {
  id: LobId;
  workId: LobId;
  name: string;
  document: LobScenarioDocument;
  /** Sobe a cada gravação: duas abas gravando o mesmo cenário não se atropelam. */
  revision: number;
  createdBy: LobId;
  createdAt: string;
  updatedBy?: LobId;
  updatedAt: string;
  /** Adotado como oficial (regra 6): fica na lista só para leitura. */
  adoptedBy?: LobId;
  adoptedAt?: string;
}
/** O cenário na lista, sem o documento. */
export interface LobScenarioSummary extends Omit<LobScenario, 'document'> {
  createdByName?: string;
  adoptedByName?: string;
  /** Alterações gravadas no oficial depois da cópia (do Histórico), para o aviso antes de adotar (regra 7). */
  officialChanges?: number;
  /** Término do cenário (último dia trabalhado), para a lista. */
  finish?: LocalDate;
}

export const LOB_SCENARIO_LIMITS = {
  /** Cenários abertos por obra (regra 8); os adotados não contam. */
  open: 10,
  name: 120,
} as const;

class ScenarioError extends Error {}
const fail = (message: string): never => {
  throw new ScenarioError(message);
};
export const isLobScenarioError = (error: unknown) => error instanceof ScenarioError;

/** Nome do cenário: espaços juntos, de 1 a 120 caracteres, sem repetir outro aberto da obra (sem acento e caixa). */
export function validScenarioName(value: unknown, others: readonly Pick<LobScenario, 'id' | 'name' | 'adoptedAt'>[], selfId?: LobId) {
  const name = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  if (!name) fail('Informe o nome do cenário.');
  if (name.length > LOB_SCENARIO_LIMITS.name) fail(`O nome do cenário passa de ${LOB_SCENARIO_LIMITS.name} caracteres.`);
  const key = normalizeName(name);
  if (others.some(o => o.id !== selfId && !o.adoptedAt && normalizeName(o.name) === key))
    fail(`Já existe um cenário "${name}" nesta obra.`);
  return name;
}

/** A cópia do oficial na hora do "Novo cenário" (regra 1). */
export function newScenarioDocument(official: Pick<LobData, 'activities' | 'dependencies' | 'calendar'>): LobScenarioDocument {
  return {
    v: 1,
    activities: official.activities.map(a => ({ ...a })),
    dependencies: official.dependencies.map(d => ({ ...d })),
    services: [],
    launches: [],
    ...(official.calendar ? { calendar: official.calendar } : {}),
  };
}

/** Lê o documento gravado sem confiar na forma (veio do banco, de outra versão): listas ausentes viram vazias. */
export function scenarioDocumentFrom(value: unknown): LobScenarioDocument {
  const v = (value && typeof value === 'object' ? value : {}) as Partial<LobScenarioDocument>;
  const list = <T>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : []);
  return {
    v: 1,
    activities: list<LobActivity>(v.activities),
    dependencies: list<LobDependency>(v.dependencies),
    services: list<LobService>(v.services),
    launches: list<LobLaunch>(v.launches),
    ...(v.calendar ? { calendar: v.calendar } : {}),
  };
}

/** A obra vista pelo cenário: o oficial com os blocos, as ligações, o calendário e os lançamentos do cenário. Bloco
 * de um local ou serviço que o oficial excluiu depois da cópia sai (e as ligações dele). As datas reais e a
 * observação de cada bloco vêm do oficial (a medição é só do oficial). */
export function scenarioData(official: LobData, scenario: Pick<LobScenario, 'document'>): LobData {
  const doc = scenario.document;
  const officialServices = new Set(official.services.map(s => s.id));
  const services = [...official.services, ...doc.services.filter(s => !officialServices.has(s.id))];
  const serviceIds = new Set(services.map(s => s.id));
  const localIds = new Set(official.locals.map(l => l.id));
  const officialById = new Map(official.activities.map(a => [a.id, a]));
  const activities: LobActivity[] = [];
  for (const a of doc.activities) {
    if (!serviceIds.has(a.serviceId) || (a.localId !== null && !localIds.has(a.localId))) continue;
    const real = officialById.get(a.id);
    if (!real) {
      activities.push(a);
      continue;
    }
    const { actualStart, actualFinish, notes, ...plan } = a;
    void actualStart;
    void actualFinish;
    void notes;
    activities.push({
      ...plan,
      ...(real.actualStart ? { actualStart: real.actualStart } : {}),
      ...(real.actualFinish ? { actualFinish: real.actualFinish } : {}),
      ...(real.notes ? { notes: real.notes } : {}),
    });
  }
  const ids = new Set(activities.map(a => a.id));
  const dependencies = doc.dependencies.filter(d => ids.has(d.predecessorId) && ids.has(d.successorId));
  const officialLaunches = new Set(official.launches.map(l => l.id));
  const { calendar: _official, ...rest } = official;
  void _official;
  return {
    ...rest,
    services,
    activities,
    dependencies,
    launches: [...official.launches, ...doc.launches.filter(l => !officialLaunches.has(l.id))],
    ...(doc.calendar ? { calendar: doc.calendar } : {}),
  };
}

/** Comandos que valem dentro do cenário (regra 2): tudo o que mexe em datas e lógica. Medição, fotos, custos, cadastro
 * de locais e de serviços e linhas de base ficam só no oficial. `create_service` vale porque "Nova tarefa" e o marco
 * criam o serviço; o serviço criado fica no cenário. */
const SCENARIO_COMMANDS: ReadonlySet<string> = new Set<LobCommand['type']>([
  'create_service',
  'create_activity',
  'update_activity',
  'delete_activity',
  'delete_activities',
  'remove_slack',
  'add_dependency',
  'update_dependency',
  'remove_dependency',
  'launch_flow',
  'sync_flow',
  'set_calendar',
  'set_activity_dates',
  'move_service',
  'edit_service',
  'revert_service_edit',
]);
/** Recusa, com a razão, o comando que não vale no cenário. `extra` acrescenta tipos de comando de outras etapas (o
 * desfazer genérico) sem este arquivo precisar conhecê-los. */
export function checkScenarioCommand(command: LobCommand, extra: readonly string[] = []) {
  if (!SCENARIO_COMMANDS.has(command.type) && !extra.includes(command.type)) {
    if (/measurement|items|photo|remove_item/.test(command.type)) fail('Medição e fotos ficam só no oficial. Volte ao oficial para medir.');
    if (command.type.includes('cost')) fail('Custos ficam só no oficial.');
    if (command.type.includes('baseline')) fail('Linhas de base ficam só no oficial.');
    if (command.type.includes('local')) fail('O cadastro de locais fica só no oficial.');
    fail('Esta alteração vale só no oficial. Volte ao oficial para fazê-la.');
  }
  if (command.type === 'update_activity') {
    const { activityId: _id, start: _start, durationDays: _duration, deadline: _deadline, type: _type, ...official } = command;
    void _id;
    void _start;
    void _duration;
    void _deadline;
    void _type;
    if (Object.values(official).some(v => v !== undefined))
      fail('No cenário só se mudam datas, durações e prazos. Datas reais e observações ficam no oficial.');
  }
}

/** Uma gravação, como o planejador de comandos a monta (`LobMutation` da camada de aplicação), só com as tabelas
 * que o cenário guarda. */
export interface ScenarioWrite {
  insert: { activities: LobActivity[]; dependencies: LobDependency[]; services: LobService[]; launches: LobLaunch[] };
  update: { activities: LobActivity[]; dependencies: LobDependency[]; services: LobService[]; launches: LobLaunch[] };
  delete: { activities: LobId[]; dependencies: LobId[]; services: LobId[]; launches: LobId[] };
  calendar?: LobCalendar;
}
/** Leva ao documento do cenário o que o planejador gravaria no banco. Serviço do oficial não muda no cenário (nome e
 * cor são cadastro); serviço e lançamento criados no cenário podem sair (o desfazer de um lançamento). */
export function applyScenarioWrite(
  official: Pick<LobData, 'services'>,
  doc: LobScenarioDocument,
  write: ScenarioWrite,
): LobScenarioDocument {
  const officialServices = new Set(official.services.map(s => s.id));
  if (write.update.services.length) fail('O cadastro dos serviços fica só no oficial.');
  for (const id of write.delete.services) if (officialServices.has(id)) fail('Serviço do oficial não se exclui no cenário.');
  const replace = <T extends { id: string }>(list: T[], updates: T[], label: string) => {
    if (!updates.length) return list;
    const byId = new Map(updates.map(u => [u.id, u]));
    const ids = new Set(list.map(x => x.id));
    for (const u of updates) if (!ids.has(u.id)) fail(`${label} não está no cenário. Recarregue a página.`);
    return list.map(x => byId.get(x.id) ?? x);
  };
  const drop = <T extends { id: string }>(list: T[], ids: LobId[]) => {
    if (!ids.length) return list;
    const gone = new Set(ids);
    return list.filter(x => !gone.has(x.id));
  };
  const add = <T extends { id: string }>(list: T[], inserted: T[], label: string) => {
    if (!inserted.length) return list;
    const ids = new Set(list.map(x => x.id));
    for (const x of inserted) if (ids.has(x.id)) fail(`${label} já está no cenário. Recarregue a página.`);
    return [...list, ...inserted];
  };
  const activities = add(
    replace(drop(doc.activities, write.delete.activities), write.update.activities, 'Um dos blocos'),
    write.insert.activities,
    'Um dos blocos',
  );
  const kept = new Set(activities.map(a => a.id));
  const removedDeps = new Set(write.delete.dependencies);
  const dependencies = add(
    replace(
      doc.dependencies.filter(d => !removedDeps.has(d.id) && kept.has(d.predecessorId) && kept.has(d.successorId)),
      write.update.dependencies,
      'Uma das ligações',
    ),
    write.insert.dependencies,
    'Uma das ligações',
  );
  return {
    v: 1,
    activities,
    dependencies,
    services: add(drop(doc.services, write.delete.services), write.insert.services, 'Um dos serviços'),
    launches: add(
      replace(drop(doc.launches, write.delete.launches), write.update.launches, 'Um dos lançamentos'),
      write.insert.launches,
      'Um dos lançamentos',
    ),
    ...(write.calendar ? { calendar: write.calendar } : doc.calendar ? { calendar: doc.calendar } : {}),
  };
}

// ─── Comparar com o oficial (regras 4 e 5) ─────────────────────────────────────

export interface ScenarioMilestoneDelta {
  activityId: LobId;
  name: string;
  localId: LobId | null;
  official?: LocalDate;
  scenario?: LocalDate;
  /** Dias úteis do marco no cenário em relação ao oficial: positivo = depois. */
  deltaDays?: number;
}
export interface ScenarioComparison {
  officialFinish?: LocalDate;
  scenarioFinish?: LocalDate;
  /** Término do cenário em relação ao oficial, em dias úteis do calendário do cenário: negativo = antes. */
  finishDeltaDays?: number;
  /** Blocos com data ou duração diferente, novos no cenário e excluídos no cenário. */
  changed: number;
  added: number;
  removed: number;
  milestones: ScenarioMilestoneDelta[];
}
export function compareScenario(official: LobData, scenario: LobData): ScenarioComparison {
  const officialSpan = lobSpan(official.activities, official.calendar);
  const scenarioSpan = lobSpan(scenario.activities, scenario.calendar);
  const before = new Map(official.activities.map(a => [a.id, a]));
  const after = new Map(scenario.activities.map(a => [a.id, a]));
  let changed = 0,
    added = 0,
    removed = 0;
  for (const a of scenario.activities) {
    const o = before.get(a.id);
    if (!o) added++;
    else if (o.start !== a.start || o.durationDays !== a.durationDays) changed++;
  }
  for (const o of official.activities) if (!after.has(o.id)) removed++;
  const names = new Map(scenario.services.map(s => [s.id, s.name]));
  const milestones: ScenarioMilestoneDelta[] = [];
  for (const a of [...scenario.activities, ...official.activities.filter(o => !after.has(o.id))]) {
    if (a.durationDays !== 0) continue;
    const o = before.get(a.id);
    const s = after.get(a.id);
    const officialDate = o ? activityFinish(o, official.calendar) : undefined;
    const scenarioDate = s ? activityFinish(s, scenario.calendar) : undefined;
    milestones.push({
      activityId: a.id,
      name: names.get(a.serviceId) ?? 'Marco',
      localId: a.localId,
      official: officialDate,
      scenario: scenarioDate,
      deltaDays: officialDate && scenarioDate ? workdayDelta(officialDate, scenarioDate, scenario.calendar) : undefined,
    });
  }
  milestones.sort((x, y) => (x.scenario ?? x.official ?? '').localeCompare(y.scenario ?? y.official ?? ''));
  return {
    officialFinish: officialSpan?.finish,
    scenarioFinish: scenarioSpan?.finish,
    finishDeltaDays: officialSpan && scenarioSpan ? workdayDelta(officialSpan.finish, scenarioSpan.finish, scenario.calendar) : undefined,
    changed,
    added,
    removed,
    milestones,
  };
}

// ─── Adotar como oficial (regras 6 e 7) ────────────────────────────────────────

export interface ScenarioAdoption {
  services: LobService[];
  launches: LobLaunch[];
  insertActivities: LobActivity[];
  updateActivities: LobActivity[];
  deleteActivities: LobId[];
  insertDependencies: LobDependency[];
  updateDependencies: LobDependency[];
  deleteDependencies: LobId[];
  calendar?: LobCalendar;
  /** Blocos que o cenário excluiu mas o oficial já mediu: ficam no oficial (regra 7). */
  keptMeasured: LobActivity[];
  /** Blocos e ligações que o oficial ganhou depois da cópia: ficam. */
  keptOfficialAdded: number;
  /** Blocos ou ligações do cenário que não couberam (o oficial ganhou o mesmo serviço no mesmo local depois da cópia,
   * ou a ligação fecharia um ciclo com uma ligação nova do oficial). */
  skipped: number;
}
/** O que "Adotar como oficial" leva ao oficial (regras 6 e 7): datas, durações, prazos, ligações, blocos novos e
 * excluídos, serviços e lançamentos criados no cenário e o calendário do cenário. O que o oficial ganhou DEPOIS da
 * cópia (bloco ou ligação criado depois de `scenario.createdAt`) fica; bloco medido nunca é excluído; e a rede final
 * passa pela cascata de sempre, para nenhuma sucessora ficar antes do mínimo. `now` carimba o que muda. */
export function planScenarioAdoption(official: LobData, scenario: LobScenario, now: string): ScenarioAdoption {
  const view = scenarioData(official, scenario);
  const copiedAt = scenario.createdAt;
  const measured = new Set(official.items.map(i => i.activityId));
  const officialById = new Map(official.activities.map(a => [a.id, a]));
  const viewById = new Map(view.activities.map(a => [a.id, a]));
  const officialServiceIds = new Set(official.services.map(s => s.id));
  const usedServices = new Set(view.activities.map(a => a.serviceId));
  const services = scenario.document.services.filter(s => !officialServiceIds.has(s.id) && usedServices.has(s.id));
  const officialLaunchIds = new Set(official.launches.map(l => l.id));
  const usedLaunches = new Set(view.activities.map(a => a.launchId).filter(Boolean));
  const launches = scenario.document.launches.filter(l => !officialLaunchIds.has(l.id) && usedLaunches.has(l.id));

  const keptMeasured: LobActivity[] = [];
  const deleteActivities: LobId[] = [];
  let keptOfficialAdded = 0;
  let skipped = 0;
  const finalActivities = new Map<LobId, LobActivity>();
  for (const o of official.activities) {
    if (viewById.has(o.id)) continue;
    if (o.createdAt > copiedAt) {
      keptOfficialAdded++;
      finalActivities.set(o.id, o);
    } else if (measured.has(o.id)) {
      keptMeasured.push(o);
      finalActivities.set(o.id, o);
    } else deleteActivities.push(o.id);
  }
  const taken = new Set([...finalActivities.values()].map(a => `${a.serviceId}|${a.localId ?? ''}`));
  const insertActivities: LobActivity[] = [];
  const updateActivities: LobActivity[] = [];
  for (const a of view.activities) {
    const o = officialById.get(a.id);
    if (o) {
      const next: LobActivity = { ...o, start: a.start, durationDays: a.durationDays, ...(a.deadline ? { deadline: a.deadline } : {}) };
      if (!a.deadline) delete next.deadline;
      finalActivities.set(a.id, next);
      taken.add(`${a.serviceId}|${a.localId ?? ''}`);
      if (o.start !== next.start || o.durationDays !== next.durationDays || o.deadline !== next.deadline)
        updateActivities.push({ ...next, updatedAt: now });
      continue;
    }
    const key = `${a.serviceId}|${a.localId ?? ''}`;
    if (taken.has(key)) {
      skipped++;
      continue;
    }
    taken.add(key);
    const { actualStart: _s, actualFinish: _f, ...plan } = a;
    void _s;
    void _f;
    const created: LobActivity = { ...plan, createdAt: now, updatedAt: now };
    finalActivities.set(a.id, created);
    insertActivities.push(created);
  }

  const officialDeps = new Map(official.dependencies.map(d => [d.id, d]));
  const viewDeps = new Map(view.dependencies.map(d => [d.id, d]));
  const deleteDependencies: LobId[] = [];
  let finalDeps: LobDependency[] = [];
  for (const d of official.dependencies) {
    const bothKept = finalActivities.has(d.predecessorId) && finalActivities.has(d.successorId);
    if (!bothKept) {
      deleteDependencies.push(d.id);
      continue;
    }
    if (viewDeps.has(d.id)) continue;
    if (d.createdAt > copiedAt || keptMeasured.some(k => k.id === d.predecessorId || k.id === d.successorId)) {
      if (d.createdAt > copiedAt) keptOfficialAdded++;
      finalDeps.push(d);
    } else deleteDependencies.push(d.id);
  }
  const insertDependencies: LobDependency[] = [];
  const updateDependencies: LobDependency[] = [];
  for (const d of view.dependencies) {
    if (!finalActivities.has(d.predecessorId) || !finalActivities.has(d.successorId)) {
      skipped++;
      continue;
    }
    const o = officialDeps.get(d.id);
    if (o) {
      finalDeps.push(d);
      if (o.lagDays !== d.lagDays || (o.type ?? 'TI') !== (d.type ?? 'TI') || o.kind !== d.kind) updateDependencies.push(d);
      continue;
    }
    if (
      finalDeps.some(x => x.predecessorId === d.predecessorId && x.successorId === d.successorId) ||
      wouldCycle(finalDeps, d.predecessorId, d.successorId)
    ) {
      skipped++;
      continue;
    }
    const created = { ...d, createdAt: now };
    finalDeps.push(created);
    insertDependencies.push(created);
  }
  finalDeps = finalDeps.filter(d => !deleteDependencies.includes(d.id));

  // A rede final pela cascata de sempre (o oficial pode ter ganhado ligações depois da cópia).
  const calendar = view.calendar;
  const activities = [...finalActivities.values()];
  for (const pushed of cascade(activities, finalDeps, calendar)) {
    const inserted = insertActivities.find(a => a.id === pushed.id);
    if (inserted) {
      inserted.start = pushed.start;
      continue;
    }
    const updated = updateActivities.find(a => a.id === pushed.id);
    if (updated) updated.start = pushed.start;
    else updateActivities.push({ ...pushed, updatedAt: now });
  }
  const calendarChanged = !sameLobCalendar(official.calendar, view.calendar);
  // A cascata pode devolver um bloco à data do oficial (ex.: a ligação do bloco medido que ficou): esse não muda.
  const changedActivities = updateActivities.filter(a => {
    const o = officialById.get(a.id);
    return !o || o.start !== a.start || o.durationDays !== a.durationDays || o.deadline !== a.deadline;
  });
  return {
    services,
    launches,
    insertActivities,
    updateActivities: changedActivities,
    deleteActivities,
    insertDependencies,
    updateDependencies,
    deleteDependencies,
    ...(calendarChanged && view.calendar ? { calendar: view.calendar } : {}),
    keptMeasured,
    keptOfficialAdded,
    skipped,
  };
}
