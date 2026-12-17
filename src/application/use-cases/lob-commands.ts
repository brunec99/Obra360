import {
  activityEnd,
  activityFinish,
  applyCalendar,
  calendarChangePreview,
  cascade,
  closedMeasurements,
  DELAY_CAUSES,
  editableMeasurement,
  fromLongTermPlan,
  isLobError,
  isLobLinkType,
  linkTypeOf,
  LOB_COLORS,
  LOB_LIMITS,
  lobPhotoPaths,
  measuredPercents,
  moveActivity,
  nextWorkday,
  normalizeName,
  openMeasurement,
  planLaunch,
  removeSlackPreview,
  topologicalActivities,
  validateMeasurementValue,
  wouldCycle,
  type FlowService,
  type LobActivity,
  type LobBaseline,
  type LobCalendar,
  type LobChangeSet,
  type LobCommand,
  type LobCostItem,
  type LobData,
  type LobDependency,
  type LobLaunch,
  type LobLaunchAfter,
  type LobLaunchParams,
  type LobLinkRevert,
  type LobLinkType,
  type LobLocal,
  type LobPackageEdit,
  type LobMeasurement,
  type LobMeasurementItem,
  type LobPhoto,
  type LobRowChanges,
  type LobService,
  type LobDirection,
  type LobRhythm,
  type LocalDate,
  type ServiceFlow,
} from '../../domain/lob';
import { normalizeLobCalendar, sameLobCalendar } from '../../domain/lob-calendar';
import { isStartedActivity, PACKAGE_LIMITS, planPackageEdit, planPackageMove } from '../../domain/lob-package';
import { planFlowSync } from '../../domain/lob-flow-sync';
import { planScenarioAdoption, type LobScenario } from '../../domain/lob-scenario';
import type { LobTouched } from '../../domain/lob-undo';
import { isLocalDate, type LongTermPlanDocument } from '../../domain/long-term-plan';
import { formatDate } from '../../shared/format';

/** Regras da Linha de Balanço (aba 1, visões Linha de Balanço e Medições), sem banco: recebe os
 * dados atuais de UMA obra e devolve o que gravar, como `terminality-commands.ts`. A rota carrega a
 * obra, chama o planejador e só então escreve; o que o planejador recusa sai como erro com
 * mensagem pronta para a tela. */

/** As tabelas de linhas da obra. O calendário (`LobData.calendar`) não é uma delas: é um registro só
 * por obra, gravado por `LobMutation.calendar`. */
export type LobTable = Exclude<keyof LobData, 'calendar'>;
export const LOB_TABLES: readonly LobTable[] = [
  'locals',
  'services',
  'activities',
  'dependencies',
  'baselines',
  'launches',
  'measurements',
  'items',
  'photos',
  'costs',
];

export interface LobRowSet {
  locals: LobLocal[];
  services: LobService[];
  activities: LobActivity[];
  dependencies: LobDependency[];
  baselines: LobBaseline[];
  launches: LobLaunch[];
  measurements: LobMeasurement[];
  items: LobMeasurementItem[];
  photos: LobPhoto[];
  costs: LobCostItem[];
}
/** O que um comando grava. O repositório apaga (filhos antes), insere (pais antes), atualiza e,
 * por último, remove os arquivos do bucket. */
export interface LobMutation {
  workId: string;
  insert: LobRowSet;
  update: LobRowSet;
  delete: Record<LobTable, string[]>;
  removeFiles: string[];
  /** Calendário de dias úteis a gravar (`set_calendar`); gravado antes das datas dos blocos. */
  calendar?: { value: LobCalendar; updatedBy: string; updatedAt: string };
  /** Números do comando para a tela avisar (lançamento: blocos lançados e mantidos). */
  summary?: Record<string, number>;
}
export interface LobContext {
  actorId: string;
  now: string;
  today?: string;
  newId: () => string;
}
/** O que a rota precisa carregar além da obra: o fluxo a lançar ou o plano do Planejador a importar. */
export interface LobExtras {
  flow?: ServiceFlow;
  plannerDocument?: LongTermPlanDocument;
  /** O cenário a adotar (`adopt_scenario`). */
  scenario?: LobScenario;
}
export type LobTarget = { workId: string } | { table: LobTable; id: string };

export const LOB_COMMAND_TYPES = [
  'create_locals',
  'rename_local',
  'reorder_locals',
  'delete_local',
  'create_service',
  'update_service',
  'delete_service',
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
  'import_planner',
  'create_baseline',
  'restore_baseline',
  'delete_baseline',
  'set_reference_baseline',
  'adopt_scenario',
  'open_measurement',
  'update_measurement',
  'save_items',
  'remove_item',
  'close_measurement',
  'delete_measurement',
  'add_photo',
  'delete_photo',
  'save_costs',
  'set_calendar',
  'set_activity_dates',
  'move_service',
  'edit_service',
  'revert_service_edit',
  'revert_changes',
] as const satisfies readonly LobCommand['type'][];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BATCH_NAMES = 300;
const MAX_ITEMS = 2000;

class CommandError extends Error {}
const fail = (message: string): never => {
  throw new CommandError(message);
};
export const isLobCommandError = (error: unknown) => error instanceof CommandError || isLobError(error);

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const requiredId = (value: unknown, message: string) => (typeof value === 'string' && value ? value : fail(message));
const optionalText = (value: unknown, max: number, label: string): string | null | undefined => {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (typeof value !== 'string') return fail(`${label} inválido.`);
  if (value.length > max) fail(`${label} passa de ${max} caracteres.`);
  return value.trim();
};
const date = (value: unknown, label: string): LocalDate => (isLocalDate(value) ? value : fail(`${label} inválida.`));
const optionalDate = (value: unknown, label: string): LocalDate | null | undefined => {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  return date(value, label);
};
const integer = (value: unknown, min: number, max: number, message: string) => {
  const n = typeof value === 'string' ? Number(value) : value;
  return Number.isInteger(n) && (n as number) >= min && (n as number) <= max ? (n as number) : fail(message);
};
/** Duração de um bloco: de 0 (marco, 16/12/2026) a `LOB_LIMITS.durationDays`. Se o zero vale para o serviço (só no
 * de marco) e se o marco fica em zero, quem confere é o planejador (`checkDuration`), que conhece o serviço. */
const duration = (value: unknown) =>
  integer(value, 0, LOB_LIMITS.durationDays, `Duração inválida: informe de 1 a ${LOB_LIMITS.durationDays} dias úteis (0 só no marco).`);
/** Tipo de ligação vindo do navegador: ausente = TI; qualquer outro texto é recusado. */
const linkType = (value: unknown): LobLinkType | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  return isLobLinkType(value) ? value : fail('Tipo de ligação inválido: use TI, II, TT ou IT.');
};
const color = (value: unknown, fallback: string) =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback;
function validName(value: unknown, label: string) {
  const name = text(value).replace(/\s+/g, ' ');
  if (!name) fail(`Informe o nome ${label}.`);
  if (name.length > LOB_LIMITS.name) fail(`O nome ${label} passa de ${LOB_LIMITS.name} caracteres.`);
  return name;
}
function rejectDuplicate(name: string, existing: { id: string; name: string }[], message: string, selfId?: string) {
  const key = normalizeName(name);
  if (existing.some(e => e.id !== selfId && normalizeName(e.name) === key)) fail(message);
}

// ─── Leitura do comando ─────────────────────────────────────────────────────────

function parseRhythm(value: unknown): LobRhythm {
  const r = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  if (r.kind === 'takt')
    return {
      kind: 'takt',
      days: integer(r.days, 1, LOB_LIMITS.taktDays, `Takt inválido: informe de 1 a ${LOB_LIMITS.taktDays} dias úteis.`),
    };
  if (r.kind === 'together') return { kind: 'together' };
  return { kind: 'continuous' };
}
const parseDirection = (value: unknown): LobDirection => (value === 'top_down' ? 'top_down' : 'bottom_up');

/** Texto colado do orçamento: sem espaços nas pontas nem repetidos; o limite vale depois de limpar. */
const cleanText = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');
/** Arredonda a centavos pela notação decimal (1.005 → 1.01), que `Math.round(x * 100)` erra. */
function toCents(value: number) {
  const rounded = Math.round(Number(`${value}e2`));
  return (Number.isFinite(rounded) ? rounded : Math.round(value * 100)) / 100 || 0;
}

/** Itens de `save_costs` (11/11/2026, apropriação de custos): só forma e tipos; pacote, existência
 * e limite por obra ficam no planejador. O valor chega em número (a tela converte com `parseMoney`). */
function parseCosts(c: Record<string, unknown>): Pick<Extract<LobCommand, { type: 'save_costs' }>, 'upsert' | 'remove'> {
  if (!Array.isArray(c.upsert) || !Array.isArray(c.remove)) fail('Lista de itens de custo inválida.');
  const rawUpsert = c.upsert as unknown[];
  const rawRemove = c.remove as unknown[];
  if (!rawUpsert.length && !rawRemove.length) fail('Nenhum item de custo para salvar.');
  if (rawUpsert.length > LOB_LIMITS.costBatch || rawRemove.length > LOB_LIMITS.costBatch)
    fail(`Salve no máximo ${LOB_LIMITS.costBatch} itens de custo por vez.`);
  const costId = (value: unknown) => {
    const id = requiredId(value, 'Item de custo sem identificador.');
    if (!UUID.test(id)) fail('Identificador do item de custo inválido.');
    return id;
  };
  const saved = new Set<string>();
  const upsert = rawUpsert.map((raw, index) => {
    const i = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const id = costId(i.id);
    if (saved.has(id)) fail('Um item de custo aparece duas vezes na gravação. Recarregue a página.');
    saved.add(id);
    const description = cleanText(i.description);
    const code = cleanText(i.code);
    // Nas mensagens, o item pelo que a pessoa vê na tela: a descrição, o código ou a posição.
    const label = description ? `"${description.slice(0, 60)}"` : code ? `O item ${code}` : `O item ${index + 1}`;
    if (i.code !== undefined && i.code !== null && typeof i.code !== 'string') fail(`${label}: código inválido.`);
    if (code.length > LOB_LIMITS.costCode) fail(`${label}: o código passa de ${LOB_LIMITS.costCode} caracteres.`);
    if (!description) fail(`${label}: informe a descrição do item de custo.`);
    if (description.length > LOB_LIMITS.costDescription) fail(`${label}: a descrição passa de ${LOB_LIMITS.costDescription} caracteres.`);
    const serviceId = i.serviceId === undefined || i.serviceId === null || i.serviceId === '' ? null : i.serviceId;
    if (serviceId !== null && typeof serviceId !== 'string') fail(`${label}: pacote inválido.`);
    if (typeof i.amount !== 'number' || !Number.isFinite(i.amount)) fail(`${label}: valor inválido. Informe o valor em reais.`);
    if ((i.amount as number) < 0) fail(`${label}: o valor não pode ser negativo.`);
    const amount = toCents(i.amount as number);
    if (amount > LOB_LIMITS.maxCostAmount) fail(`${label}: o valor passa do teto de R$ 1 trilhão por item.`);
    return { id, serviceId: serviceId as string | null, code: code || null, description, amount };
  });
  const removed = new Set<string>();
  const remove = rawRemove.map(value => {
    const id = costId(value);
    if (saved.has(id)) fail('Um item de custo não pode ser salvo e excluído na mesma gravação. Recarregue a página.');
    if (removed.has(id)) fail('Um item de custo aparece duas vezes entre os excluídos. Recarregue a página.');
    removed.add(id);
    return id;
  });
  return { upsert, remove };
}

/** Lista de datas de blocos (`set_activity_dates` e o "Desfazer" de "Editar o pacote"). */
function parseDateItems(value: unknown) {
  if (!Array.isArray(value)) fail('Lista de datas inválida.');
  const rawItems = value as unknown[];
  if (rawItems.length > LOB_LIMITS.activities) fail(`Devolva no máximo ${LOB_LIMITS.activities} blocos por vez.`);
  const seen = new Set<string>();
  return rawItems.map(raw => {
    const i = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const activityId = requiredId(i.activityId, 'Bloco não informado.');
    if (seen.has(activityId)) fail('Um bloco aparece duas vezes na lista de datas.');
    seen.add(activityId);
    return {
      activityId,
      start: date(i.start, 'Data de início'),
      durationDays: duration(i.durationDays),
    };
  });
}
const lag = (value: unknown) =>
  integer(
    value ?? 0,
    -LOB_LIMITS.lagDays,
    LOB_LIMITS.lagDays,
    `Espera inválida: use de −${LOB_LIMITS.lagDays} a ${LOB_LIMITS.lagDays} dias úteis.`,
  );

/** "Editar o pacote" (25/11/2026): só forma e tipos; pacote, locais e ciclo ficam em `planPackageEdit`. */
function parsePackageEdit(c: Record<string, unknown>): LobPackageEdit {
  const serviceId = requiredId(c.serviceId, 'Pacote não informado.');
  if (!Array.isArray(c.localIds) || !c.localIds.length) fail('Marque ao menos um local.');
  const localIds = [...new Set((c.localIds as unknown[]).map(id => requiredId(id, 'Local inválido.')))];
  if (localIds.length > LOB_LIMITS.locals) fail(`Marque no máximo ${LOB_LIMITS.locals} locais.`);
  const durationDays =
    c.durationDays === undefined || c.durationDays === null || c.durationDays === ''
      ? undefined
      : integer(c.durationDays, 1, LOB_LIMITS.durationDays, `Duração inválida: informe de 1 a ${LOB_LIMITS.durationDays} dias úteis.`);
  if (!Array.isArray(c.rules)) fail('Lista de predecessoras inválida.');
  const rawRules = c.rules as unknown[];
  if (rawRules.length > PACKAGE_LIMITS.rules) fail(`Use no máximo ${PACKAGE_LIMITS.rules} predecessoras por vez.`);
  const rules = rawRules.map(raw => {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const ruleType = linkType(r.type);
    return {
      serviceId: requiredId(r.serviceId, 'Pacote da predecessora não informado.'),
      localOffset: integer(
        r.localOffset ?? 0,
        -PACKAGE_LIMITS.localOffset,
        PACKAGE_LIMITS.localOffset,
        `Local da predecessora inválido: use até ${PACKAGE_LIMITS.localOffset} locais abaixo ou acima.`,
      ),
      lagDays: lag(r.lagDays),
      ...(ruleType && ruleType !== 'TI' ? { type: ruleType } : {}),
    };
  });
  if (new Set(rules.map(r => `${r.serviceId}|${r.localOffset}`)).size !== rules.length)
    fail('A mesma predecessora aparece duas vezes. Deixe uma linha por pacote e local.');
  return {
    serviceId,
    localIds,
    durationDays,
    rhythm: c.rhythm === 'keep' ? 'keep' : 'chain',
    lagDays: lag(c.lagDays),
    rules,
    mode: c.mode === 'add' ? 'add' : 'replace',
  };
}

/** Ligações a devolver no "Desfazer" de "Editar o pacote". */
function parseLinkRevert(value: unknown): LobLinkRevert {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  if (!Array.isArray(v.remove) || !Array.isArray(v.restore) || !Array.isArray(v.update)) fail('Lista de ligações inválida.');
  const all = [...(v.remove as unknown[]), ...(v.restore as unknown[]), ...(v.update as unknown[])];
  if (all.length > LOB_LIMITS.activities) fail('Ligações demais para desfazer de uma vez.');
  return {
    remove: (v.remove as unknown[]).map(id => requiredId(id, 'Ligação inválida.')),
    restore: (v.restore as unknown[]).map(raw => {
      const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      return {
        id: requiredId(d.id, 'Ligação inválida.'),
        predecessorId: requiredId(d.predecessorId, 'Predecessora não informada.'),
        successorId: requiredId(d.successorId, 'Sucessora não informada.'),
        lagDays: lag(d.lagDays),
        kind: d.kind === 'crew' ? ('crew' as const) : ('fs' as const),
        type: linkType(d.type),
        createdAt: typeof d.createdAt === 'string' && !Number.isNaN(Date.parse(d.createdAt)) ? d.createdAt : undefined,
      };
    }),
    update: (v.update as unknown[]).map(raw => {
      const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      return { dependencyId: requiredId(d.dependencyId, 'Ligação inválida.'), lagDays: lag(d.lagDays), type: linkType(d.type) };
    }),
  };
}

/** "Depois de um serviço da obra" do lançamento (16/12/2026): só forma e tipos; o serviço é conferido em `planLaunch`. */
function parseLaunchAfter(value: unknown): LobLaunchAfter {
  const a = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return {
    serviceId: requiredId(a.serviceId, 'Escolha o serviço que o fluxo segue.'),
    localOffset: integer(
      a.localOffset ?? 0,
      -LOB_LIMITS.localOffset,
      LOB_LIMITS.localOffset,
      `Local da predecessora inválido: use até ${LOB_LIMITS.localOffset} locais abaixo ou acima.`,
    ),
    lagDays: lag(a.lagDays),
    // O tipo só fica quando não é TI, como nos fluxos (regra 14 do modelo, 16/12/2026).
    ...(a.type !== undefined && linkType(a.type) !== 'TI' ? { type: linkType(a.type) } : {}),
  };
}
/** Os serviços do fluxo guardados no lançamento (`flowServices`), reconstruídos campo a campo: voltam do navegador
 * no desfazer e não podem levar outra coisa para a tabela. */
function parseStoredFlowServices(value: unknown): FlowService[] {
  if (!Array.isArray(value) || value.length > LOB_LIMITS.flowServices) return fail('Serviços do fluxo do lançamento inválidos.');
  return value.map(raw => {
    const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const name =
      typeof s.name === 'string' && s.name.trim() && s.name.length <= LOB_LIMITS.name ? s.name : fail('Serviço do fluxo inválido.');
    const service: FlowService = {
      id: requiredId(s.id, 'Serviço do fluxo inválido.'),
      name,
      color: color(s.color, LOB_COLORS[0]),
      durationDays: integer(s.durationDays, 1, LOB_LIMITS.durationDays, 'Duração do serviço do fluxo inválida.'),
      predecessors: (Array.isArray(s.predecessors) ? s.predecessors : []).map(rawLink => {
        const link = (rawLink && typeof rawLink === 'object' ? rawLink : {}) as Record<string, unknown>;
        return { serviceId: requiredId(link.serviceId, 'Predecessora do fluxo inválida.'), lagDays: lag(link.lagDays) };
      }),
    };
    const team = optionalText(s.team, LOB_LIMITS.name, 'Equipe');
    const unit = optionalText(s.unit, 40, 'Unidade');
    if (team) service.team = team;
    if (unit) service.unit = unit;
    if (typeof s.standardActivityId === 'string' && s.standardActivityId && s.standardActivityId.length <= 80)
      service.standardActivityId = s.standardActivityId;
    return service;
  });
}
/** Parâmetros do lançamento: os do comando `launch_flow` e, com `stored`, os guardados na linha do lançamento (com a
 * revisão e a foto do fluxo), que voltam no desfazer. Sem `after`, a data de início é obrigatória, como sempre; com
 * `after`, ela é o "Não antes de" e pode faltar. Chave sem valor não entra (o lançamento antigo continua igual). */
function parseLaunchParams(value: unknown, stored = false): LobLaunchParams {
  const p = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  if (!Array.isArray(p.localIds) || !p.localIds.every(id => typeof id === 'string' && id)) fail('Marque os locais do lançamento.');
  const after = p.after === undefined || p.after === null ? undefined : parseLaunchAfter(p.after);
  const start =
    after && (p.start === undefined || p.start === null || p.start === '')
      ? undefined
      : date(p.start, after ? 'Data "Não antes de"' : 'Data de início');
  const params: LobLaunchParams = {
    localIds: [...new Set(p.localIds as string[])],
    direction: parseDirection(p.direction),
    rhythm: parseRhythm(p.rhythm),
  };
  if (start) params.start = start;
  if (after) params.after = after;
  if (stored) {
    if (p.flowRevision !== undefined && p.flowRevision !== null)
      params.flowRevision = integer(p.flowRevision, 0, Number.MAX_SAFE_INTEGER, 'Revisão do fluxo do lançamento inválida.');
    if (p.flowServices !== undefined && p.flowServices !== null) params.flowServices = parseStoredFlowServices(p.flowServices);
  }
  return params;
}

// ─── Desfazer e refazer de tudo (16/12/2026) ─────────────────────────────────────

/** Todos os campos de `T` obrigatórios na montagem, ainda que indefinidos: um campo novo nos blocos ou nas
 * ligações (a etapa seguinte acrescenta) quebra a compilação aqui até ser lido, em vez de passar sem conferência. */
type Fields<T> = { [K in keyof Required<T>]: T[K] | undefined };
/** Tira as chaves indefinidas: a linha lida fica igual à que a tela mandou (`{ notes: undefined }` não é `{}`). */
function compact<T>(fields: Fields<T>): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) if (value !== undefined) out[key] = value;
  return out as T;
}
const record = (value: unknown) => (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
/** Carimbo de hora como veio (o planejador decide se vale): texto que é data, senão vazio. */
const stampText = (value: unknown) => (typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : '');
const optionalId = (value: unknown, message: string) =>
  value === undefined || value === null || value === '' ? undefined : requiredId(value, message);

function parseActivityRow(raw: unknown): LobActivity {
  const a = record(raw);
  return compact<LobActivity>({
    id: requiredId(a.id, 'Bloco sem identificador.'),
    workId: requiredId(a.workId, 'Obra não informada.'),
    serviceId: requiredId(a.serviceId, 'Serviço não informado.'),
    // Nulo só no marco da obra inteira (0079); o planejador confere com o pacote.
    localId: a.localId === null ? null : requiredId(a.localId, 'Local não informado.'),
    start: date(a.start, 'Data de início'),
    durationDays: duration(a.durationDays),
    deadline: optionalDate(a.deadline, 'Data do prazo') ?? undefined,
    actualStart: optionalDate(a.actualStart, 'Data de início real') ?? undefined,
    actualFinish: optionalDate(a.actualFinish, 'Data de término real') ?? undefined,
    notes: optionalText(a.notes, LOB_LIMITS.notes, 'Observação') || undefined,
    launchId: optionalId(a.launchId, 'Lançamento do bloco inválido.'),
    createdAt: stampText(a.createdAt),
    updatedAt: stampText(a.updatedAt),
  });
}
function parseDependencyRow(raw: unknown): LobDependency {
  const d = record(raw);
  if (d.kind !== undefined && d.kind !== 'fs' && d.kind !== 'crew') fail('Tipo de ligação inválido.');
  return compact<LobDependency>({
    id: requiredId(d.id, 'Ligação sem identificador.'),
    workId: requiredId(d.workId, 'Obra não informada.'),
    predecessorId: requiredId(d.predecessorId, 'Predecessora não informada.'),
    successorId: requiredId(d.successorId, 'Sucessora não informada.'),
    lagDays: lag(d.lagDays),
    kind: d.kind === 'crew' ? 'crew' : 'fs',
    type: linkType(d.type),
    createdAt: stampText(d.createdAt),
  });
}
function parseServiceRow(raw: unknown): LobService {
  const s = record(raw);
  if (typeof s.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(s.color)) fail('Cor do pacote inválida.');
  return compact<LobService>({
    id: requiredId(s.id, 'Pacote sem identificador.'),
    workId: requiredId(s.workId, 'Obra não informada.'),
    name: validName(s.name, 'do serviço'),
    color: (s.color as string).toLowerCase(),
    team: optionalText(s.team, LOB_LIMITS.name, 'Equipe') || undefined,
    unit: optionalText(s.unit, 40, 'Unidade') || undefined,
    orderIndex: integer(s.orderIndex ?? 0, 0, 1_000_000, 'Ordem do pacote inválida.'),
    milestone: s.milestone === true ? true : undefined,
    createdAt: stampText(s.createdAt),
    updatedAt: stampText(s.updatedAt),
  });
}
function parseLaunchRow(raw: unknown): LobLaunch {
  const l = record(raw);
  const flowName = typeof l.flowName === 'string' ? l.flowName.trim() : '';
  if (!flowName || flowName.length > LOB_LIMITS.name) fail('Nome do fluxo do lançamento inválido.');
  return compact<LobLaunch>({
    id: requiredId(l.id, 'Lançamento sem identificador.'),
    workId: requiredId(l.workId, 'Obra não informada.'),
    flowId: optionalId(l.flowId, 'Fluxo do lançamento inválido.'),
    flowName,
    params: parseLaunchParams(l.params, true),
    activityCount: integer(l.activityCount ?? 0, 0, LOB_LIMITS.activities, 'Contagem de blocos do lançamento inválida.'),
    launchedBy: requiredId(l.launchedBy, 'Autor do lançamento não informado.'),
    launchedAt: stampText(l.launchedAt),
  });
}
/** Uma tabela do desfazer: as três listas (ausentes = vazias), cada id uma vez só. */
function parseRowChanges<T extends { id: string }>(value: unknown, parseRow: (raw: unknown) => T, what: string): LobRowChanges<T> {
  const v = record(value);
  const list = (x: unknown) => (x === undefined ? [] : Array.isArray(x) ? (x as unknown[]) : fail(`Lista de ${what} inválida.`));
  const rawInsert = list(v.insert);
  const rawUpdate = list(v.update);
  const rawRemove = list(v.remove);
  if (rawInsert.length + rawUpdate.length + rawRemove.length > LOB_LIMITS.activities * 2) fail(`Alterações demais em ${what} de uma vez.`);
  const changes: LobRowChanges<T> = {
    insert: rawInsert.map(parseRow),
    update: rawUpdate.map(parseRow),
    remove: rawRemove.map(id => requiredId(id, `Identificador inválido em ${what}.`)),
  };
  const ids = [...changes.insert.map(r => r.id), ...changes.update.map(r => r.id), ...changes.remove];
  if (new Set(ids).size !== ids.length) fail(`Um registro aparece duas vezes em ${what}.`);
  return changes;
}
function parseChangeSet(c: Record<string, unknown>): LobChangeSet {
  const set: LobChangeSet = {
    activities: parseRowChanges(c.activities, parseActivityRow, 'blocos'),
    dependencies: parseRowChanges(c.dependencies, parseDependencyRow, 'ligações'),
    services: parseRowChanges(c.services, parseServiceRow, 'pacotes'),
    launches: parseRowChanges(c.launches, parseLaunchRow, 'lançamentos'),
  };
  if (c.calendar !== undefined && c.calendar !== null) {
    try {
      set.calendar = normalizeLobCalendar(c.calendar);
    } catch (error) {
      return fail(error instanceof Error ? error.message : 'Calendário inválido.');
    }
  }
  return set;
}

/** Confere forma e tipos de um comando vindo do navegador. Regras de negócio ficam no planejador. */
export function parseLobCommand(input: unknown): LobCommand {
  if (!input || typeof input !== 'object') fail('Comando inválido.');
  const c = input as Record<string, unknown>;
  const type = c.type as LobCommand['type'];
  if (!LOB_COMMAND_TYPES.includes(type)) fail('Comando desconhecido.');
  const workId = () => requiredId(c.workId, 'Obra não informada.');
  switch (type) {
    case 'create_locals': {
      if (!Array.isArray(c.names)) fail('Lista de nomes inválida.');
      const names = (c.names as unknown[]).map(v => text(v)).filter(Boolean);
      if (!names.length) fail('Informe ao menos um nome de local.');
      if (names.length > MAX_BATCH_NAMES) fail(`Cadastre no máximo ${MAX_BATCH_NAMES} locais por vez.`);
      return { type, workId: workId(), names };
    }
    case 'rename_local':
      return { type, localId: requiredId(c.localId, 'Local não informado.'), name: validName(c.name, 'do local') };
    case 'reorder_locals': {
      if (!Array.isArray(c.localIds) || !c.localIds.every(id => typeof id === 'string' && id)) fail('Ordem dos locais inválida.');
      return { type, workId: workId(), localIds: c.localIds as string[] };
    }
    case 'delete_local':
      return { type, localId: requiredId(c.localId, 'Local não informado.') };
    case 'create_service':
      return {
        type,
        workId: workId(),
        name: validName(c.name, 'do serviço'),
        color: typeof c.color === 'string' ? c.color : undefined,
        team: optionalText(c.team, LOB_LIMITS.name, 'Equipe') ?? undefined,
        unit: optionalText(c.unit, 40, 'Unidade') ?? undefined,
        ...(c.milestone === true ? { milestone: true } : {}),
      };
    case 'update_service':
      return {
        type,
        serviceId: requiredId(c.serviceId, 'Serviço não informado.'),
        name: c.name === undefined ? undefined : validName(c.name, 'do serviço'),
        color: typeof c.color === 'string' ? c.color : undefined,
        team: optionalText(c.team, LOB_LIMITS.name, 'Equipe'),
        unit: optionalText(c.unit, 40, 'Unidade'),
      };
    case 'delete_service':
      return { type, serviceId: requiredId(c.serviceId, 'Serviço não informado.') };
    case 'create_activity':
      return {
        type,
        workId: workId(),
        serviceId: requiredId(c.serviceId, 'Serviço não informado.'),
        // Nulo = obra inteira (só o marco; o planejador confere).
        localId: c.localId === null ? null : requiredId(c.localId, 'Local não informado.'),
        start: date(c.start, 'Data de início'),
        durationDays: duration(c.durationDays),
        ...(c.deadline === undefined || c.deadline === null || c.deadline === '' ? {} : { deadline: date(c.deadline, 'Data do prazo') }),
      };
    case 'update_activity':
      return {
        type,
        activityId: requiredId(c.activityId, 'Bloco não informado.'),
        start: c.start === undefined ? undefined : date(c.start, 'Data de início'),
        durationDays: c.durationDays === undefined ? undefined : duration(c.durationDays),
        notes: optionalText(c.notes, LOB_LIMITS.notes, 'Observação'),
        actualStart: optionalDate(c.actualStart, 'Data de início real'),
        actualFinish: optionalDate(c.actualFinish, 'Data de término real'),
        ...(c.deadline !== undefined ? { deadline: optionalDate(c.deadline, 'Data do prazo') } : {}),
      };
    case 'delete_activity':
      return { type, activityId: requiredId(c.activityId, 'Bloco não informado.') };
    case 'delete_activities': {
      const work = workId();
      if (!Array.isArray(c.activityIds)) fail('Lista de blocos inválida.');
      const rawIds = c.activityIds as unknown[];
      if (!rawIds.length) fail('Marque ao menos um bloco para excluir.');
      if (rawIds.length > LOB_LIMITS.activities) fail(`Exclua no máximo ${LOB_LIMITS.activities} blocos por vez.`);
      const seen = new Set<string>();
      const activityIds = rawIds.map(raw => {
        const id = requiredId(raw, 'Bloco não informado.');
        if (seen.has(id)) fail('Um bloco aparece duas vezes na lista a excluir.');
        seen.add(id);
        return id;
      });
      return { type, workId: work, activityIds };
    }
    case 'remove_slack':
      return { type, workId: workId() };
    case 'add_dependency':
      return {
        type,
        workId: workId(),
        predecessorId: requiredId(c.predecessorId, 'Predecessora não informada.'),
        successorId: requiredId(c.successorId, 'Sucessora não informada.'),
        lagDays: integer(
          c.lagDays ?? 0,
          -LOB_LIMITS.lagDays,
          LOB_LIMITS.lagDays,
          `Espera inválida: use de −${LOB_LIMITS.lagDays} a ${LOB_LIMITS.lagDays} dias úteis.`,
        ),
        kind: c.kind === 'crew' ? 'crew' : 'fs',
        // Só quando vem: sem tipo, o comando fica como era antes da 0079 (TI).
        ...(c.linkType !== undefined ? { linkType: linkType(c.linkType) } : {}),
      };
    case 'update_dependency': {
      const lagDays = c.lagDays === undefined ? undefined : lag(c.lagDays);
      const nextType = linkType(c.linkType);
      if (lagDays === undefined && nextType === undefined) fail('Informe a espera ou o tipo da ligação.');
      return {
        type,
        dependencyId: requiredId(c.dependencyId, 'Dependência não informada.'),
        ...(lagDays !== undefined ? { lagDays } : {}),
        ...(nextType !== undefined ? { linkType: nextType } : {}),
      };
    }
    case 'remove_dependency':
      return { type, dependencyId: requiredId(c.dependencyId, 'Dependência não informada.') };
    case 'launch_flow':
      return { type, workId: workId(), flowId: requiredId(c.flowId, 'Fluxo não informado.'), params: parseLaunchParams(c.params) };
    case 'sync_flow':
      return { type, workId: workId(), flowId: requiredId(c.flowId, 'Fluxo não informado.'), removeDropped: c.removeDropped === true };
    case 'import_planner':
      return { type, workId: workId() };
    case 'create_baseline':
      return { type, workId: workId(), name: validName(c.name, 'da linha de base') };
    case 'restore_baseline':
    case 'delete_baseline':
    case 'set_reference_baseline':
      return { type, baselineId: requiredId(c.baselineId, 'Linha de base não informada.') };
    case 'adopt_scenario':
      // O nome vem do cenário carregado pela rota, nunca do navegador.
      return { type, workId: workId(), scenarioId: requiredId(c.scenarioId, 'Cenário não informado.') };
    case 'open_measurement': {
      const measurementId = requiredId(c.measurementId, 'Medição não informada.');
      if (!UUID.test(measurementId)) fail('Identificador da medição inválido.');
      return { type, workId: workId(), measurementId, date: date(c.date, 'Data da medição') };
    }
    case 'update_measurement':
      return {
        type,
        measurementId: requiredId(c.measurementId, 'Medição não informada.'),
        date: c.date === undefined ? undefined : date(c.date, 'Data da medição'),
        note: optionalText(c.note, LOB_LIMITS.notes, 'Observação'),
      };
    case 'save_items': {
      if (!Array.isArray(c.items)) fail('Lista de lançamentos inválida.');
      const rawItems = c.items as unknown[];
      if (rawItems.length > MAX_ITEMS) fail(`Salve no máximo ${MAX_ITEMS} lançamentos por vez.`);
      const items = rawItems.map(raw => {
        const i = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
        const itemId = requiredId(i.itemId, 'Lançamento sem identificador.');
        if (!UUID.test(itemId)) fail('Identificador do lançamento inválido.');
        return {
          itemId,
          activityId: requiredId(i.activityId, 'Lançamento sem bloco.'),
          value: typeof i.value === 'number' || typeof i.value === 'string' ? i.value : fail('Informe o realizado acumulado.'),
          note: optionalText(i.note, LOB_LIMITS.notes, 'Observação'),
          delayCause: optionalText(i.delayCause, LOB_LIMITS.name, 'Motivo do atraso'),
        };
      });
      if (!items.length) fail('Nenhum lançamento para salvar.');
      return { type, measurementId: requiredId(c.measurementId, 'Medição não informada.'), items };
    }
    case 'remove_item':
      return { type, itemId: requiredId(c.itemId, 'Lançamento não informado.') };
    case 'close_measurement':
    case 'delete_measurement':
      return { type, measurementId: requiredId(c.measurementId, 'Medição não informada.') };
    case 'add_photo': {
      const photoId = requiredId(c.photoId, 'Identificador da foto ausente.');
      if (!UUID.test(photoId)) fail('Identificador da foto inválido.');
      const dimension = (v: unknown) => (v === undefined || v === null ? undefined : integer(v, 1, 20_000, 'Dimensão da foto inválida.'));
      return {
        type,
        itemId: requiredId(c.itemId, 'Lançamento não informado.'),
        photoId,
        storagePath: requiredId(c.storagePath, 'Caminho da foto ausente.'),
        thumbPath: requiredId(c.thumbPath, 'Caminho da miniatura ausente.'),
        width: dimension(c.width),
        height: dimension(c.height),
        bytes:
          c.bytes === undefined || c.bytes === null
            ? undefined
            : integer(c.bytes, 1, LOB_LIMITS.maxPhotoBytes, 'A foto passa do tamanho máximo.'),
      };
    }
    case 'delete_photo':
      return { type, photoId: requiredId(c.photoId, 'Foto não informada.') };
    case 'save_costs':
      return { type, workId: workId(), ...parseCosts(c) };
    case 'set_calendar': {
      let calendar: LobCalendar;
      try {
        calendar = normalizeLobCalendar(c.calendar);
      } catch (error) {
        return fail(error instanceof Error ? error.message : 'Calendário inválido.');
      }
      return { type, workId: workId(), calendar };
    }
    case 'set_activity_dates': {
      const items = parseDateItems(c.items);
      if (!items.length) fail('Nenhuma data para devolver.');
      return { type, workId: workId(), items };
    }
    case 'move_service':
      return {
        type,
        workId: workId(),
        serviceId: requiredId(c.serviceId, 'Pacote não informado.'),
        deltaDays: integer(
          c.deltaDays,
          -PACKAGE_LIMITS.deltaDays,
          PACKAGE_LIMITS.deltaDays,
          `Deslocamento inválido: use de −${PACKAGE_LIMITS.deltaDays} a ${PACKAGE_LIMITS.deltaDays} dias úteis.`,
        ),
      };
    case 'edit_service':
      return { type, workId: workId(), ...parsePackageEdit(c) };
    case 'revert_service_edit':
      return { type, workId: workId(), items: parseDateItems(c.items), links: parseLinkRevert(c.links) };
    case 'revert_changes': {
      const work = workId();
      const label = text(c.label).replace(/\s+/g, ' ').slice(0, 160) || 'alteração';
      return { type, workId: work, direction: c.direction === 'redo' ? 'redo' : 'undo', label, ...parseChangeSet(c) };
    }
  }
  return fail('Comando desconhecido.');
}

/** Onde o comando atua, para a rota conferir o acesso antes de carregar a obra. */
export function lobCommandTarget(command: LobCommand): LobTarget {
  switch (command.type) {
    case 'rename_local':
    case 'delete_local':
      return { table: 'locals', id: command.localId };
    case 'update_service':
    case 'delete_service':
      return { table: 'services', id: command.serviceId };
    case 'update_activity':
    case 'delete_activity':
      return { table: 'activities', id: command.activityId };
    case 'update_dependency':
    case 'remove_dependency':
      return { table: 'dependencies', id: command.dependencyId };
    case 'restore_baseline':
    case 'delete_baseline':
    case 'set_reference_baseline':
      return { table: 'baselines', id: command.baselineId };
    case 'update_measurement':
    case 'save_items':
    case 'close_measurement':
    case 'delete_measurement':
      return { table: 'measurements', id: command.measurementId };
    case 'remove_item':
    case 'add_photo':
      return { table: 'items', id: command.itemId };
    case 'delete_photo':
      return { table: 'photos', id: command.photoId };
    // Os demais, inclusive `save_costs`, `set_calendar`, `set_activity_dates`, `delete_activities` e
    // `remove_slack`, levam a obra no próprio comando.
    default:
      return { workId: command.workId };
  }
}

// ─── Planejamento ───────────────────────────────────────────────────────────────

const emptySet = (): LobRowSet => ({
  locals: [],
  services: [],
  activities: [],
  dependencies: [],
  baselines: [],
  launches: [],
  measurements: [],
  items: [],
  photos: [],
  costs: [],
});
const emptyMutation = (workId: string): LobMutation => ({
  workId,
  insert: emptySet(),
  update: emptySet(),
  delete: {
    locals: [],
    services: [],
    activities: [],
    dependencies: [],
    baselines: [],
    launches: [],
    measurements: [],
    items: [],
    photos: [],
    costs: [],
  },
  removeFiles: [],
});
const byId = <T extends { id: string }>(list: T[]) => new Map(list.map(item => [item.id, item]));
const label = (data: LobData, a: LobActivity) =>
  `${data.services.find(s => s.id === a.serviceId)?.name ?? 'Serviço'} · ${
    a.localId === null ? 'obra inteira' : (data.locals.find(l => l.id === a.localId)?.name ?? 'local')
  }`;
/** Duração de acordo com o serviço (16/12/2026): o serviço de marco só tem blocos de duração 0, e os demais, de 1 dia
 * útil para cima. Vale em todo comando que grava duração. */
function checkDuration(data: LobData, serviceId: string, durationDays: number) {
  const service = data.services.find(s => s.id === serviceId);
  if (service?.milestone && durationDays !== 0) fail(`"${service.name}" é um marco: a duração fica em zero.`);
  if (!service?.milestone && durationDays < 1)
    fail(`Duração inválida: informe de 1 a ${LOB_LIMITS.durationDays} dias úteis. Só o marco tem duração zero.`);
}
/** Até três nomes numa mensagem: "A", "A e B", "A, B e C", "A, B, C e mais 4". */
function someLabels(labels: string[]) {
  if (labels.length > 3) return `${labels.slice(0, 3).join(', ')} e mais ${labels.length - 3}`;
  if (labels.length <= 1) return labels.join('');
  return `${labels.slice(0, -1).join(', ')} e ${labels[labels.length - 1]}`;
}

/** Aplica as mudanças de datas da cascata ao conjunto de atualização, com carimbo. Índice por bloco:
 * uma cascata de centenas de blocos não pode procurar cada um na lista (23/11/2026). */
function pushChanged(mutation: LobMutation, changed: LobActivity[], now: string) {
  if (!changed.length) return;
  const pending = byId(mutation.update.activities);
  for (const a of changed) {
    const existing = pending.get(a.id);
    if (existing) Object.assign(existing, { start: a.start, durationDays: a.durationDays, updatedAt: now });
    else {
      const next = { ...a, updatedAt: now };
      mutation.update.activities.push(next);
      pending.set(next.id, next);
    }
  }
}
/** Blocos com a atualização pendente aplicada por cima dos atuais. */
const merged = (data: LobData, mutation: LobMutation) => {
  const updates = byId(mutation.update.activities);
  return data.activities.map(a => updates.get(a.id) ?? a);
};

function snapshotBaseline(data: LobData, name: string, automatic: boolean, context: LobContext): LobBaseline {
  return {
    id: context.newId(),
    workId: data.activities[0]?.workId ?? data.locals[0]?.workId ?? data.services[0]?.workId ?? '',
    name,
    automatic,
    createdBy: context.actorId,
    createdAt: context.now,
    snapshot: data.activities.map(a => ({
      activityId: a.id,
      serviceId: a.serviceId,
      localId: a.localId,
      start: a.start,
      durationDays: a.durationDays,
      // O término fica na foto: o calendário da obra pode mudar depois.
      finish: activityFinish(a, data.calendar),
    })),
  };
}
/** Nome livre para uma linha de base automática: "Antes do lançamento 23/11/2026", "… (2)", "… (3)". */
function automaticBaselineName(data: LobData, base: string) {
  const taken = new Set(data.baselines.map(b => normalizeName(b.name)));
  let name = base;
  for (let n = 2; taken.has(normalizeName(name)); n++) name = `${base} (${n})`;
  return name;
}

/** Medição que o comando pode alterar (regra 24); a rota já conferiu que ela é da obra. */
function editable(data: LobData, measurementId: string): LobMeasurement {
  const m = data.measurements.find(x => x.id === measurementId) ?? fail('Medição não encontrada. Recarregue a página.');
  const allowed = editableMeasurement(data.measurements);
  if (!allowed || allowed.id !== m.id) fail('Só a última medição pode ser alterada. As anteriores ficam só para consulta.');
  return m;
}
/** Acumulado que valia antes de uma medição: o da medição fechada anterior a ela. */
function previousPercents(data: LobData, measurement: LobMeasurement) {
  const others = data.measurements.filter(
    m =>
      m.id !== measurement.id &&
      m.status === 'closed' &&
      (m.date < measurement.date || (m.date === measurement.date && m.number < measurement.number)),
  );
  return measuredPercents(others, data.items);
}

/** O bloco com as datas reais preenchidas por um lançamento (regra 22), ou `undefined` se nada muda. */
function withActualDates(activity: LobActivity, value: number, date: LocalDate, now: string): LobActivity | undefined {
  const next = { ...activity, updatedAt: now };
  let changed = false;
  if (value > 0 && !next.actualStart) {
    next.actualStart = date;
    changed = true;
  }
  if (value >= 100 && !next.actualFinish) {
    next.actualFinish = date;
    if (!next.actualStart) next.actualStart = date;
    changed = true;
  }
  return changed ? next : undefined;
}

export function planLobCommand(data: LobData, command: LobCommand, context: LobContext, extras: LobExtras = {}): LobMutation {
  const today = context.today ?? context.now.slice(0, 10);
  const now = context.now;
  const workIdOf = (): string => {
    if ('workId' in command) return command.workId;
    const target = lobCommandTarget(command) as { table: LobTable; id: string };
    const row = (data[target.table] as { id: string; workId: string }[]).find(r => r.id === target.id);
    return row?.workId ?? fail('Registro não encontrado. Recarregue a página.');
  };
  const workId = workIdOf();
  // Dias úteis da obra: todo cálculo de data abaixo passa por ele (ausente = segunda a sexta).
  const calendar = data.calendar;
  const mutation = emptyMutation(workId);
  const stamp = { createdAt: now, updatedAt: now };

  switch (command.type) {
    // ─── Locais ───────────────────────────────────────────────────────────────
    case 'create_locals': {
      if (data.locals.length + command.names.length > LOB_LIMITS.locals) fail(`A obra aceita no máximo ${LOB_LIMITS.locals} locais.`);
      const seen = new Set(data.locals.map(l => normalizeName(l.name)));
      let orderIndex = data.locals.reduce((max, l) => Math.max(max, l.orderIndex), -1) + 1;
      for (const raw of command.names) {
        const name = validName(raw, 'do local');
        const key = normalizeName(name);
        if (seen.has(key)) fail(`O local "${name}" já existe.`);
        seen.add(key);
        mutation.insert.locals.push({ id: context.newId(), workId, name, orderIndex: orderIndex++, ...stamp });
      }
      return mutation;
    }
    case 'rename_local': {
      const local = data.locals.find(l => l.id === command.localId) ?? fail('Local não encontrado. Recarregue a página.');
      rejectDuplicate(command.name, data.locals, `O local "${command.name}" já existe.`, local.id);
      mutation.update.locals.push({ ...local, name: command.name, updatedAt: now });
      return mutation;
    }
    case 'reorder_locals': {
      const ids = new Set(data.locals.map(l => l.id));
      if (command.localIds.length !== ids.size || command.localIds.some(id => !ids.has(id)) || new Set(command.localIds).size !== ids.size)
        fail('A ordem não bate com os locais da obra. Recarregue a página.');
      const locals = byId(data.locals);
      command.localIds.forEach((id, index) => {
        const local = locals.get(id)!;
        if (local.orderIndex !== index) mutation.update.locals.push({ ...local, orderIndex: index, updatedAt: now });
      });
      return mutation;
    }
    case 'delete_local': {
      const local = data.locals.find(l => l.id === command.localId) ?? fail('Local não encontrado. Recarregue a página.');
      const blocks = data.activities.filter(a => a.localId === local.id).length;
      if (blocks) fail(`O local "${local.name}" tem ${blocks} ${blocks === 1 ? 'bloco' : 'blocos'}. Exclua-os antes de excluir o local.`);
      mutation.delete.locals.push(local.id);
      return mutation;
    }
    // ─── Serviços ─────────────────────────────────────────────────────────────
    case 'create_service': {
      if (data.services.length >= LOB_LIMITS.services) fail(`A obra aceita no máximo ${LOB_LIMITS.services} serviços.`);
      rejectDuplicate(command.name, data.services, `O serviço "${command.name}" já existe.`);
      mutation.insert.services.push({
        id: context.newId(),
        workId,
        name: command.name,
        color: color(command.color, LOB_COLORS[data.services.length % LOB_COLORS.length]),
        team: command.team,
        unit: command.unit,
        orderIndex: data.services.reduce((max, s) => Math.max(max, s.orderIndex), -1) + 1,
        ...(command.milestone ? { milestone: true } : {}),
        ...stamp,
      });
      return mutation;
    }
    case 'update_service': {
      const service = data.services.find(s => s.id === command.serviceId) ?? fail('Serviço não encontrado. Recarregue a página.');
      const next = { ...service, updatedAt: now };
      if (command.name !== undefined) {
        rejectDuplicate(command.name, data.services, `O serviço "${command.name}" já existe.`, service.id);
        next.name = command.name;
      }
      if (command.color !== undefined) next.color = color(command.color, service.color);
      if (command.team !== undefined) next.team = command.team ?? undefined;
      if (command.unit !== undefined) next.unit = command.unit ?? undefined;
      mutation.update.services.push(next);
      return mutation;
    }
    case 'delete_service': {
      const service = data.services.find(s => s.id === command.serviceId) ?? fail('Serviço não encontrado. Recarregue a página.');
      const blocks = data.activities.filter(a => a.serviceId === service.id);
      const ids = new Set(blocks.map(b => b.id));
      if (data.items.some(i => ids.has(i.activityId))) fail(`"${service.name}" já tem medições registradas e não pode ser excluído.`);
      mutation.delete.activities.push(...ids);
      mutation.delete.dependencies.push(
        ...data.dependencies.filter(d => ids.has(d.predecessorId) || ids.has(d.successorId)).map(d => d.id),
      );
      mutation.delete.services.push(service.id);
      return mutation;
    }
    // ─── Blocos e dependências ────────────────────────────────────────────────
    case 'create_activity': {
      const service = data.services.find(s => s.id === command.serviceId) ?? fail('Serviço não encontrado. Recarregue a página.');
      // Obra inteira (local nulo) só para marco (regra 17 do modelo de 16/12/2026).
      if (command.localId === null) {
        if (!service.milestone) fail('Só o marco pode valer para a obra inteira. Escolha um local.');
      } else if (!data.locals.some(l => l.id === command.localId)) fail('Local não encontrado. Recarregue a página.');
      if (data.activities.some(a => a.serviceId === command.serviceId && a.localId === command.localId))
        fail(command.localId === null ? `O marco "${service.name}" já está na obra inteira.` : 'Este serviço já tem um bloco neste local.');
      checkDuration(data, service.id, command.durationDays);
      if (data.activities.length >= LOB_LIMITS.activities) fail(`A obra aceita no máximo ${LOB_LIMITS.activities} blocos.`);
      mutation.insert.activities.push({
        id: context.newId(),
        workId,
        serviceId: command.serviceId,
        localId: command.localId,
        start: nextWorkday(command.start, calendar),
        durationDays: command.durationDays,
        ...(command.deadline ? { deadline: command.deadline } : {}),
        ...stamp,
      });
      return mutation;
    }
    case 'update_activity': {
      const activity = data.activities.find(a => a.id === command.activityId) ?? fail('Bloco não encontrado. Recarregue a página.');
      if (command.durationDays !== undefined) checkDuration(data, activity.serviceId, command.durationDays);
      if (command.start !== undefined || command.durationDays !== undefined) {
        const changed = moveActivity(
          data.activities,
          data.dependencies,
          activity.id,
          command.start ?? activity.start,
          command.durationDays,
          calendar,
        );
        pushChanged(mutation, changed, now);
      }
      const current = mutation.update.activities.find(a => a.id === activity.id) ?? { ...activity, updatedAt: now };
      if (command.notes !== undefined) current.notes = command.notes ?? undefined;
      if (command.actualStart !== undefined) current.actualStart = command.actualStart ?? undefined;
      if (command.actualFinish !== undefined) current.actualFinish = command.actualFinish ?? undefined;
      if (command.deadline !== undefined) current.deadline = command.deadline ?? undefined;
      if (current.actualStart && current.actualStart > today) fail('A data de início real não pode estar no futuro.');
      if (current.actualFinish && current.actualFinish > today) fail('A data de término real não pode estar no futuro.');
      if (current.actualStart && current.actualFinish && current.actualFinish < current.actualStart)
        fail('O término real não pode vir antes do início real.');
      if (!mutation.update.activities.some(a => a.id === activity.id)) mutation.update.activities.push(current);
      return mutation;
    }
    case 'delete_activity': {
      const activity = data.activities.find(a => a.id === command.activityId) ?? fail('Bloco não encontrado. Recarregue a página.');
      if (data.items.some(i => i.activityId === activity.id)) fail(`${label(data, activity)} já foi medido e não pode ser excluído.`);
      mutation.delete.activities.push(activity.id);
      mutation.delete.dependencies.push(
        ...data.dependencies.filter(d => d.predecessorId === activity.id || d.successorId === activity.id).map(d => d.id),
      );
      return mutation;
    }
    case 'delete_activities': {
      // Vários blocos numa gravação só (02/12/2026). Recusa inteira se algum não existe mais ou já foi
      // medido: excluir só parte do que a pessoa marcou seria pior do que não excluir nada.
      const known = byId(data.activities);
      const blocks = command.activityIds.map(id => {
        const a = known.get(id);
        return a && a.workId === workId ? a : fail('Um dos blocos não existe mais. Recarregue a página.');
      });
      const measured = new Set(data.items.map(i => i.activityId));
      const locked = blocks.filter(a => measured.has(a.id)).map(a => label(data, a));
      if (locked.length === 1)
        fail(
          blocks.length === 1
            ? `${locked[0]} já foi medido e não pode ser excluído.`
            : `${locked[0]} já foi medido e não pode ser excluído. Nenhum bloco foi excluído: desmarque-o e tente de novo.`,
        );
      if (locked.length)
        fail(
          locked.length === blocks.length
            ? `Os blocos marcados já foram medidos e não podem ser excluídos: ${someLabels(locked)}.`
            : `${locked.length} blocos já foram medidos e não podem ser excluídos: ${someLabels(locked)}. Nenhum bloco foi excluído: desmarque-os e tente de novo.`,
        );
      const ids = new Set(blocks.map(a => a.id));
      // As ligações em que algum deles aparece, cada uma uma vez só (a que liga dois excluídos também).
      // Sem cascata: tirar uma predecessora só abre folga, ninguém precisa ser empurrado.
      const links = data.dependencies.filter(d => ids.has(d.predecessorId) || ids.has(d.successorId)).map(d => d.id);
      for (const id of ids) mutation.delete.activities.push(id);
      for (const id of new Set(links)) mutation.delete.dependencies.push(id);
      mutation.summary = { deleted: mutation.delete.activities.length, links: mutation.delete.dependencies.length };
      return mutation;
    }
    case 'remove_slack': {
      // "Remover folgas" (02/12/2026): cada bloco não iniciado com predecessora vai para o mínimo que
      // elas permitem (`removeSlack`); os demais ficam. Mesma conta da pergunta que a tela faz antes.
      const preview = removeSlackPreview(data.activities, data.dependencies, calendar);
      if (!preview.changed.length) fail('Nenhuma folga para remover: cada bloco com predecessora já começa logo depois dela.');
      // Regra 11: antes de mexer nas datas, a foto automática do cronograma. O calendário não muda aqui,
      // então as linhas de base antigas (sem término na foto) não precisam ser completadas.
      if (data.baselines.length >= LOB_LIMITS.baselines)
        fail(`A obra já tem ${LOB_LIMITS.baselines} linhas de base. Exclua alguma antes de remover as folgas.`);
      const name = automaticBaselineName(data, `Antes de remover folgas ${formatDate(today)}`);
      mutation.insert.baselines.push(snapshotBaseline(data, name, true, context));
      pushChanged(mutation, preview.changed, now);
      mutation.summary = { changedBlocks: preview.changed.length, earlier: preview.earlier, later: preview.later };
      return mutation;
    }
    case 'add_dependency': {
      const pred = data.activities.find(a => a.id === command.predecessorId) ?? fail('Predecessora não encontrada. Recarregue a página.');
      const succ = data.activities.find(a => a.id === command.successorId) ?? fail('Sucessora não encontrada. Recarregue a página.');
      if (data.dependencies.some(d => d.predecessorId === pred.id && d.successorId === succ.id)) fail('Essa dependência já existe.');
      if (wouldCycle(data.dependencies, pred.id, succ.id)) fail(`Ligar ${label(data, pred)} → ${label(data, succ)} fecharia um ciclo.`);
      const kind = command.kind ?? 'fs';
      // "Equipe segue" é sempre término → início (regra 21).
      if (kind === 'crew' && command.linkType && command.linkType !== 'TI') fail('A ligação "equipe segue" é sempre término → início.');
      const dependency: LobDependency = {
        id: context.newId(),
        workId,
        predecessorId: pred.id,
        successorId: succ.id,
        lagDays: command.lagDays,
        kind,
        type: command.linkType ?? 'TI',
        createdAt: now,
      };
      mutation.insert.dependencies.push(dependency);
      pushChanged(mutation, cascade(data.activities, [...data.dependencies, dependency], calendar), now);
      return mutation;
    }
    case 'update_dependency': {
      const dependency =
        data.dependencies.find(d => d.id === command.dependencyId) ?? fail('Dependência não encontrada. Recarregue a página.');
      const nextType = command.linkType ?? linkTypeOf(dependency);
      if (dependency.kind === 'crew' && nextType !== 'TI') fail('A ligação "equipe segue" é sempre término → início.');
      const next: LobDependency = { ...dependency, lagDays: command.lagDays ?? dependency.lagDays, type: nextType };
      mutation.update.dependencies.push(next);
      pushChanged(
        mutation,
        cascade(
          data.activities,
          data.dependencies.map(d => (d.id === next.id ? next : d)),
          calendar,
        ),
        now,
      );
      return mutation;
    }
    case 'remove_dependency': {
      if (!data.dependencies.some(d => d.id === command.dependencyId)) fail('Dependência não encontrada. Recarregue a página.');
      mutation.delete.dependencies.push(command.dependencyId);
      return mutation;
    }
    // ─── Lançamento e importação ──────────────────────────────────────────────
    case 'launch_flow': {
      const flow = extras.flow ?? fail('Fluxo não encontrado. Ele pode ter sido excluído.');
      const known = new Set(data.locals.map(l => l.id));
      if (command.params.localIds.some(id => !known.has(id))) fail('Um dos locais marcados não existe mais. Recarregue a página.');
      const launchId = context.newId();
      const plan = planLaunch({
        workId,
        flow,
        flowId: flow.id,
        locals: data.locals,
        params: command.params,
        existing: data,
        launchId,
        now,
        newId: context.newId,
      });
      if (!plan.activities.length) fail('Nada a lançar: todos os blocos deste fluxo já existem nos locais marcados.');
      // Regra 10: antes de mexer numa obra que já tem blocos, uma foto automática.
      if (data.activities.length) {
        if (data.baselines.length >= LOB_LIMITS.baselines)
          fail(`A obra já tem ${LOB_LIMITS.baselines} linhas de base. Exclua alguma antes de lançar.`);
        const name = automaticBaselineName(data, `Antes do lançamento ${formatDate(today)}`);
        mutation.insert.baselines.push(snapshotBaseline(data, name, true, context));
      }
      mutation.insert.services.push(...plan.services);
      mutation.insert.activities.push(...plan.activities);
      mutation.insert.dependencies.push(...plan.dependencies);
      mutation.insert.launches.push({
        id: launchId,
        workId,
        flowId: flow.id,
        flowName: flow.name,
        // A revisão e a foto do fluxo (03/12/2026): a atualização pelo fluxo leva só o que mudar depois.
        params: { ...command.params, flowRevision: flow.revision, flowServices: flow.services },
        activityCount: plan.activities.length,
        launchedBy: context.actorId,
        launchedAt: now,
      });
      // Regra 11: a tela diz quantos blocos entraram e quantos já existiam e foram mantidos.
      mutation.summary = { launched: plan.activities.length, skipped: plan.skipped.length };
      return mutation;
    }
    case 'sync_flow': {
      // Atualizar pelo fluxo (03/12/2026): a mesma conta da pergunta que a tela faz (`planFlowSync`).
      const flow = extras.flow ?? fail('Fluxo não encontrado. Ele pode ter sido excluído.');
      const plan = planFlowSync({ workId, flow, data, today, now, newId: context.newId, removeDropped: command.removeDropped });
      if (plan.empty) fail(`A Linha de Balanço já está igual ao fluxo ${flow.name}.`);
      if (data.activities.length + plan.activities.insert.length > LOB_LIMITS.activities)
        fail(`A obra passaria de ${LOB_LIMITS.activities} blocos.`);
      // Regra 10: antes de mexer, a foto automática do cronograma.
      if (data.activities.length) {
        if (data.baselines.length >= LOB_LIMITS.baselines)
          fail(`A obra já tem ${LOB_LIMITS.baselines} linhas de base. Exclua alguma antes de atualizar pelo fluxo.`);
        const name = automaticBaselineName(data, `Antes de atualizar pelo fluxo ${flow.name} ${formatDate(today)}`);
        mutation.insert.baselines.push(snapshotBaseline(data, name, true, context));
      }
      mutation.insert.services.push(...plan.services.insert);
      mutation.update.services.push(...plan.services.update);
      mutation.insert.activities.push(...plan.activities.insert);
      mutation.update.activities.push(...plan.activities.update);
      mutation.delete.activities.push(...plan.activities.delete);
      mutation.insert.dependencies.push(...plan.dependencies.insert);
      mutation.update.dependencies.push(...plan.dependencies.update);
      mutation.delete.dependencies.push(...plan.dependencies.delete);
      mutation.update.launches.push(...plan.launches);
      const r = plan.report;
      mutation.summary = {
        added: plan.activities.insert.length,
        renamed: r.renamed.length,
        durations: r.durations.reduce((sum, d) => sum + d.blocks, 0),
        linksAdded: r.links.added,
        linksUpdated: r.links.updated,
        linksRemoved: r.links.removed,
        cycles: r.links.cycles,
        pushed: r.pushed,
        removed: r.removedBlocks,
      };
      return mutation;
    }
    case 'import_planner': {
      const document = extras.plannerDocument ?? fail('A obra não tem plano no Planejador para importar.');
      if (!document.activities.length) fail('O Planejador desta obra está vazio: não há serviços para importar.');
      if (data.activities.length)
        fail('A importação só funciona numa Linha de Balanço sem blocos. Exclua os blocos atuais ou lance o fluxo direto.');
      const imported = fromLongTermPlan(document, workId, now, context.newId, calendar);
      // Locais e serviços já cadastrados com o mesmo nome são reaproveitados.
      const localByName = new Map(data.locals.map(l => [normalizeName(l.name), l]));
      const serviceByName = new Map(data.services.map(s => [normalizeName(s.name), s]));
      const localMap = new Map<string, string>();
      const serviceMap = new Map<string, string>();
      let localOrder = data.locals.reduce((max, l) => Math.max(max, l.orderIndex), -1) + 1;
      for (const local of imported.locals) {
        const found = localByName.get(normalizeName(local.name));
        if (found) localMap.set(local.id, found.id);
        else {
          mutation.insert.locals.push({ ...local, orderIndex: localOrder++ });
          localMap.set(local.id, local.id);
        }
      }
      let serviceOrder = data.services.reduce((max, s) => Math.max(max, s.orderIndex), -1) + 1;
      for (const service of imported.services) {
        const found = serviceByName.get(normalizeName(service.name));
        if (found) serviceMap.set(service.id, found.id);
        else {
          mutation.insert.services.push({ ...service, orderIndex: serviceOrder++ });
          serviceMap.set(service.id, service.id);
        }
      }
      mutation.insert.activities.push(
        ...imported.activities.map(a => ({
          ...a,
          serviceId: serviceMap.get(a.serviceId)!,
          localId: a.localId === null ? null : localMap.get(a.localId)!,
        })),
      );
      mutation.insert.dependencies.push(...imported.dependencies);
      if (data.locals.length + mutation.insert.locals.length > LOB_LIMITS.locals) fail(`A obra passaria de ${LOB_LIMITS.locals} locais.`);
      return mutation;
    }
    // ─── Linhas de base ───────────────────────────────────────────────────────
    case 'create_baseline': {
      if (!data.activities.length) fail('Não há blocos para guardar numa linha de base.');
      if (data.baselines.length >= LOB_LIMITS.baselines) fail(`A obra aceita no máximo ${LOB_LIMITS.baselines} linhas de base.`);
      rejectDuplicate(command.name, data.baselines, `Já existe uma linha de base chamada "${command.name}".`);
      // Regra 9: uma linha de base nova entra na lista sem mudar a referência. Só a primeira manual de uma obra sem
      // referência vira a referência, que é a que o IDP já usava (a manual mais recente).
      const reference = !data.baselines.some(b => b.reference);
      mutation.insert.baselines.push({
        ...snapshotBaseline(data, command.name, false, context),
        workId,
        ...(reference ? { reference } : {}),
      });
      return mutation;
    }
    case 'restore_baseline': {
      const baseline = data.baselines.find(b => b.id === command.baselineId) ?? fail('Linha de base não encontrada. Recarregue a página.');
      const entries = byId(baseline.snapshot.map(e => ({ id: e.activityId, ...e })));
      // A data guardada pode ter virado dia sem trabalho, se o calendário mudou depois da foto.
      const restored = data.activities.map(a => {
        const e = entries.get(a.id);
        return e ? { ...a, start: nextWorkday(e.start, calendar), durationDays: e.durationDays } : a;
      });
      const changed = restored.filter((a, i) => a.start !== data.activities[i].start || a.durationDays !== data.activities[i].durationDays);
      if (!changed.length) fail('Os blocos já estão como nesta linha de base.');
      pushChanged(mutation, changed, now);
      pushChanged(mutation, cascade(restored, data.dependencies, calendar), now);
      return mutation;
    }
    case 'delete_baseline': {
      const baseline = data.baselines.find(b => b.id === command.baselineId) ?? fail('Linha de base não encontrada. Recarregue a página.');
      if (baseline.reference)
        fail(`"${baseline.name}" é a referência dos indicadores e não pode ser excluída. Torne outra a referência antes.`);
      mutation.delete.baselines.push(command.baselineId);
      return mutation;
    }
    case 'set_reference_baseline': {
      const baseline = data.baselines.find(b => b.id === command.baselineId) ?? fail('Linha de base não encontrada. Recarregue a página.');
      if (baseline.reference) fail(`"${baseline.name}" já é a referência dos indicadores.`);
      // A antiga sai primeiro: o índice único da 0080 aceita uma referência por obra (o repositório grava em ordem).
      for (const old of data.baselines.filter(b => b.reference)) mutation.update.baselines.push({ ...old, reference: false });
      mutation.update.baselines.push({ ...baseline, reference: true });
      return mutation;
    }
    case 'adopt_scenario': {
      const scenario = extras.scenario;
      if (!scenario || scenario.id !== command.scenarioId || scenario.workId !== workId)
        fail('Cenário não encontrado. Recarregue a página.');
      const adopted = scenario as LobScenario;
      if (adopted.adoptedAt) fail('Este cenário já foi adotado e fica só para leitura.');
      const plan = planScenarioAdoption(data, adopted, now);
      const blocks = plan.insertActivities.length + plan.updateActivities.length + plan.deleteActivities.length;
      const links = plan.insertDependencies.length + plan.updateDependencies.length + plan.deleteDependencies.length;
      if (!blocks && !links && !plan.calendar) fail('O cenário está igual ao oficial: não há o que adotar.');
      const total = data.activities.length + plan.insertActivities.length - plan.deleteActivities.length;
      if (total > LOB_LIMITS.activities) fail(`A obra passaria de ${LOB_LIMITS.activities} blocos.`);
      // O oficial pode ter ganhado serviços depois da cópia: os criados no cenário não podem passar do limite da obra.
      if (data.services.length + plan.services.length > LOB_LIMITS.services)
        fail(`A obra passaria de ${LOB_LIMITS.services} serviços. Exclua serviços sem blocos no oficial antes de adotar.`);
      // Regra 6: a foto de antes vai primeiro, para "Restaurar" voltar ao oficial de antes da adoção.
      if (data.activities.length) {
        const name = automaticBaselineName(data, `Antes de adotar o cenário ${adopted.name}`);
        mutation.insert.baselines.push({ ...snapshotBaseline(data, name, true, context), workId });
      }
      mutation.insert.services.push(...plan.services);
      mutation.insert.launches.push(...plan.launches);
      mutation.insert.activities.push(...plan.insertActivities);
      mutation.insert.dependencies.push(...plan.insertDependencies);
      mutation.update.activities.push(...plan.updateActivities);
      mutation.update.dependencies.push(...plan.updateDependencies);
      mutation.delete.activities.push(...plan.deleteActivities);
      mutation.delete.dependencies.push(...plan.deleteDependencies);
      if (plan.calendar) mutation.calendar = { value: plan.calendar, updatedBy: context.actorId, updatedAt: now };
      mutation.summary = {
        created: plan.insertActivities.length,
        changed: plan.updateActivities.length,
        deleted: plan.deleteActivities.length,
        links,
        keptMeasured: plan.keptMeasured.length,
        keptOfficial: plan.keptOfficialAdded,
        skipped: plan.skipped,
      };
      return mutation;
    }
    // ─── Medições ─────────────────────────────────────────────────────────────
    case 'open_measurement': {
      if (openMeasurement(data.measurements)) fail('Já existe uma medição em aberto. Salve ou exclua a atual antes de abrir outra.');
      if (data.measurements.some(m => m.id === command.measurementId)) fail('Esta medição já foi registrada.');
      if (command.date > today) fail('A data da medição não pode estar no futuro.');
      const closed = closedMeasurements(data.measurements);
      const last = closed[closed.length - 1];
      if (last && command.date < last.date) fail(`A data não pode ser anterior à medição #${last.number} (${formatDate(last.date)}).`);
      if (!data.activities.length) fail('Não há blocos para medir: lance um fluxo primeiro.');
      mutation.insert.measurements.push({
        id: command.measurementId,
        workId,
        number: data.measurements.reduce((max, m) => Math.max(max, m.number), 0) + 1,
        date: command.date,
        status: 'open',
        createdBy: context.actorId,
        ...stamp,
      });
      return mutation;
    }
    case 'update_measurement': {
      const m = editable(data, command.measurementId);
      const next = { ...m, updatedAt: now };
      if (command.date !== undefined && command.date !== m.date) {
        if (m.status === 'closed') fail('A data de uma medição salva não muda. Se estiver errada, exclua a medição e lance de novo.');
        if (command.date > today) fail('A data da medição não pode estar no futuro.');
        const closed = closedMeasurements(data.measurements).filter(x => x.id !== m.id);
        const last = closed[closed.length - 1];
        if (last && command.date < last.date) fail(`A data não pode ser anterior à medição #${last.number} (${formatDate(last.date)}).`);
        next.date = command.date;
      }
      if (command.note !== undefined) next.note = command.note ?? undefined;
      mutation.update.measurements.push(next);
      return mutation;
    }
    case 'save_items': {
      const m = editable(data, command.measurementId);
      const previous = previousPercents(data, m);
      const existing = new Map(data.items.filter(i => i.measurementId === m.id).map(i => [i.activityId, i]));
      const seen = new Set<string>();
      for (const input of command.items) {
        const activity =
          data.activities.find(a => a.id === input.activityId) ?? fail('Um dos blocos não existe mais. Recarregue a página.');
        if (seen.has(activity.id)) fail(`${label(data, activity)} aparece duas vezes no lançamento.`);
        seen.add(activity.id);
        const before = previous[activity.id] ?? 0;
        let value: number;
        try {
          value = validateMeasurementValue(input.value, before);
        } catch (error) {
          fail(`${label(data, activity)}: ${error instanceof Error ? error.message : 'valor inválido.'}`);
        }
        if (input.delayCause && !DELAY_CAUSES.includes(input.delayCause)) fail(`Motivo do atraso desconhecido: "${input.delayCause}".`);
        const current = existing.get(activity.id);
        if (current) {
          mutation.update.items.push({
            ...current,
            value: value!,
            previousValue: before,
            note: input.note === undefined ? current.note : (input.note ?? undefined),
            delayCause: input.delayCause === undefined ? current.delayCause : (input.delayCause ?? undefined),
            updatedAt: now,
          });
        } else {
          if (data.items.some(i => i.id === input.itemId)) fail('Este lançamento já foi registrado. Recarregue a página.');
          mutation.insert.items.push({
            id: input.itemId,
            measurementId: m.id,
            workId,
            activityId: activity.id,
            value: value!,
            previousValue: before,
            note: input.note ?? undefined,
            delayCause: input.delayCause ?? undefined,
            createdBy: context.actorId,
            ...stamp,
          });
        }
      }
      if (m.status === 'closed') {
        mutation.update.measurements.push({ ...m, updatedAt: now });
        // Regra 22: corrigir a última medição salva preenche as datas reais como o fechamento faria.
        for (const item of [...mutation.insert.items, ...mutation.update.items]) {
          const activity = data.activities.find(a => a.id === item.activityId);
          if (!activity) continue;
          const next = withActualDates(activity, item.value, m.date, now);
          if (next) mutation.update.activities.push(next);
        }
      }
      return mutation;
    }
    case 'remove_item': {
      const item = data.items.find(i => i.id === command.itemId) ?? fail('Lançamento não encontrado. Recarregue a página.');
      editable(data, item.measurementId);
      const photos = data.photos.filter(p => p.itemId === item.id);
      mutation.delete.photos.push(...photos.map(p => p.id));
      mutation.removeFiles.push(...photos.flatMap(p => [p.storagePath, p.thumbPath]));
      mutation.delete.items.push(item.id);
      return mutation;
    }
    case 'close_measurement': {
      const m = data.measurements.find(x => x.id === command.measurementId) ?? fail('Medição não encontrada. Recarregue a página.');
      if (m.status !== 'open') fail('Esta medição já foi salva.');
      const items = data.items.filter(i => i.measurementId === m.id);
      if (!items.length) fail('Lance o realizado de ao menos um bloco antes de salvar a medição.');
      // Regra 21: avanço sem foto não fecha a medição.
      const activities = byId(data.activities);
      const missing = items
        .filter(i => i.value > i.previousValue && !data.photos.some(p => p.itemId === i.id))
        .map(i => activities.get(i.activityId))
        .filter((a): a is LobActivity => !!a)
        .map(a => label(data, a));
      if (missing.length)
        fail(
          missing.length === 1
            ? `Avanço sem foto: ${missing[0]}. Tire ao menos uma foto do que avançou.`
            : `${missing.length} avanços sem foto: ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? '…' : ''}. Tire ao menos uma foto de cada um.`,
        );
      // Regra 22: início real no primeiro avanço, término real no 100%; o que já existe fica.
      for (const item of items) {
        const activity = activities.get(item.activityId);
        if (!activity) continue;
        const next = withActualDates(activity, item.value, m.date, now);
        if (next) mutation.update.activities.push(next);
      }
      mutation.update.measurements.push({ ...m, status: 'closed', closedAt: now, closedBy: context.actorId, updatedAt: now });
      return mutation;
    }
    case 'delete_measurement': {
      const m = editable(data, command.measurementId);
      const items = data.items.filter(i => i.measurementId === m.id);
      const itemIds = new Set(items.map(i => i.id));
      const photos = data.photos.filter(p => itemIds.has(p.itemId));
      mutation.delete.photos.push(...photos.map(p => p.id));
      mutation.removeFiles.push(...photos.flatMap(p => [p.storagePath, p.thumbPath]));
      mutation.delete.items.push(...itemIds);
      mutation.delete.measurements.push(m.id);
      // As datas reais que vieram desta medição (iguais à data dela) saem junto, a menos que outra
      // medição salva sustente a mesma data: com o lançamento apagado, elas apontariam para o nada.
      const others = data.measurements.filter(x => x.id !== m.id && x.status === 'closed');
      const remaining = measuredPercents(others, data.items);
      for (const item of items) {
        const activity = data.activities.find(a => a.id === item.activityId);
        if (!activity) continue;
        const next = { ...activity, updatedAt: now };
        let changed = false;
        if (activity.actualStart === m.date && !(remaining[activity.id] > 0)) {
          next.actualStart = undefined;
          changed = true;
        }
        if (activity.actualFinish === m.date && !(remaining[activity.id] >= 100)) {
          next.actualFinish = undefined;
          changed = true;
        }
        if (changed) mutation.update.activities.push(next);
      }
      return mutation;
    }
    case 'add_photo': {
      const item =
        data.items.find(i => i.id === command.itemId) ?? fail('Lançamento não encontrado. Salve o valor antes de anexar a foto.');
      editable(data, item.measurementId);
      if (data.photos.some(p => p.id === command.photoId)) fail('Esta foto já foi registrada.');
      const count = data.photos.filter(p => p.itemId === item.id).length;
      if (count >= LOB_LIMITS.maxPhotosPerItem) fail(`Este bloco já tem ${LOB_LIMITS.maxPhotosPerItem} fotos nesta medição, o máximo.`);
      const expected = lobPhotoPaths(workId, item.id, command.photoId);
      if (command.storagePath !== expected.storagePath || command.thumbPath !== expected.thumbPath) fail('Caminho da foto fora do padrão.');
      mutation.insert.photos.push({
        id: command.photoId,
        itemId: item.id,
        measurementId: item.measurementId,
        workId,
        activityId: item.activityId,
        storagePath: command.storagePath,
        thumbPath: command.thumbPath,
        width: command.width,
        height: command.height,
        bytes: command.bytes,
        createdBy: context.actorId,
        createdAt: now,
      });
      return mutation;
    }
    case 'delete_photo': {
      const photo = data.photos.find(p => p.id === command.photoId) ?? fail('Foto não encontrada. Recarregue a página.');
      const m = editable(data, photo.measurementId);
      const item = data.items.find(i => i.id === photo.itemId);
      const siblings = data.photos.filter(p => p.itemId === photo.itemId && p.id !== photo.id).length;
      if (m.status === 'closed' && item && item.value > item.previousValue && siblings === 0)
        fail('Esta é a única foto de um avanço numa medição já salva. Envie outra foto antes de excluir esta.');
      mutation.delete.photos.push(photo.id);
      mutation.removeFiles.push(photo.storagePath, photo.thumbPath);
      return mutation;
    }
    // ─── Apropriação de custos ────────────────────────────────────────────────
    case 'save_costs': {
      const services = new Set(data.services.map(s => s.id));
      const existing = byId(data.costs);
      let orderIndex = data.costs.reduce((max, c) => Math.max(max, c.orderIndex), -1) + 1;
      for (const input of command.upsert) {
        if (input.serviceId !== null && !services.has(input.serviceId)) fail('Pacote não encontrado. Recarregue a página.');
        const fields = {
          serviceId: input.serviceId ?? undefined,
          code: input.code || undefined,
          description: input.description,
          amount: input.amount,
        };
        const current = existing.get(input.id);
        if (!current) {
          mutation.insert.costs.push({ id: input.id, workId, ...fields, orderIndex: orderIndex++, createdBy: context.actorId, ...stamp });
          continue;
        }
        // A tela pode mandar a grade inteira: item igual ao gravado não vira escrita.
        const same =
          (current.serviceId ?? undefined) === fields.serviceId &&
          (current.code || undefined) === fields.code &&
          current.description === fields.description &&
          current.amount === fields.amount;
        if (!same) mutation.update.costs.push({ ...current, ...fields, updatedAt: now });
      }
      for (const id of command.remove) {
        if (!existing.has(id)) fail('Item de custo não encontrado. Recarregue a página.');
        mutation.delete.costs.push(id);
      }
      const total = data.costs.length + mutation.insert.costs.length - mutation.delete.costs.length;
      if (total > LOB_LIMITS.costItems)
        fail(`A obra aceita no máximo ${LOB_LIMITS.costItems} itens de custo; com esta gravação ficaria com ${total}.`);
      mutation.summary = { saved: mutation.insert.costs.length + mutation.update.costs.length, removed: mutation.delete.costs.length };
      return mutation;
    }
    // ─── Calendário de dias úteis ─────────────────────────────────────────────
    case 'set_calendar': {
      const next = command.calendar;
      if (sameLobCalendar(calendar, next)) fail('O calendário já está assim: nada a salvar.');
      // As durações em dias úteis ficam; início em dia sem trabalho vai ao próximo dia útil e a rede
      // é recalculada em cascata, tudo na mesma gravação.
      const preview = calendarChangePreview(data.activities, data.dependencies, calendar, next);
      if (preview.changedBlocks) {
        // Como no lançamento: antes de mexer nas datas, uma foto automática do cronograma.
        if (data.baselines.length >= LOB_LIMITS.baselines)
          fail(`A obra já tem ${LOB_LIMITS.baselines} linhas de base. Exclua alguma antes de mudar o calendário.`);
        const name = automaticBaselineName(data, `Antes da mudança de calendário ${formatDate(today)}`);
        mutation.insert.baselines.push(snapshotBaseline(data, name, true, context));
      }
      // Linhas de base antigas (sem o término na foto) ganham o término pelo calendário que valia até
      // aqui: depois da troca ele não poderia mais ser recalculado.
      for (const baseline of data.baselines) {
        if (baseline.snapshot.every(e => e.finish)) continue;
        mutation.update.baselines.push({
          ...baseline,
          snapshot: baseline.snapshot.map(e => (e.finish ? e : { ...e, finish: activityFinish(e, calendar) })),
        });
      }
      pushChanged(mutation, applyCalendar(data.activities, data.dependencies, next), now);
      mutation.calendar = { value: next, updatedBy: context.actorId, updatedAt: now };
      mutation.summary = { changedBlocks: preview.changedBlocks, movedStarts: preview.movedStarts };
      return mutation;
    }
    // ─── Datas de vários blocos de uma vez (o "Desfazer") ─────────────────────
    case 'set_activity_dates': {
      const wanted = byId(command.items.map(i => ({ id: i.activityId, ...i })));
      const known = byId(data.activities);
      for (const id of wanted.keys()) if (!known.has(id)) fail('Um dos blocos não existe mais. Recarregue a página.');
      for (const [id, w] of wanted) checkDuration(data, known.get(id)!.serviceId, w.durationDays);
      // Como ao restaurar uma linha de base: cada bloco volta à data pedida (no dia útil) e a rede é
      // recalculada, para ninguém ficar antes do fim das predecessoras.
      const restored = data.activities.map(a => {
        const w = wanted.get(a.id);
        return w ? { ...a, start: nextWorkday(w.start, calendar), durationDays: w.durationDays } : a;
      });
      pushChanged(
        mutation,
        restored.filter((a, i) => a.start !== data.activities[i].start || a.durationDays !== data.activities[i].durationDays),
        now,
      );
      pushChanged(mutation, cascade(restored, data.dependencies, calendar), now);
      // Bloco que a rede devolveu exatamente para onde já estava não é gravação.
      mutation.update.activities = mutation.update.activities.filter(a => {
        const current = known.get(a.id)!;
        return current.start !== a.start || current.durationDays !== a.durationDays;
      });
      if (!mutation.update.activities.length) fail('Os blocos já estão nessas datas.');
      return mutation;
    }
    // ─── Pacote inteiro (25/11/2026) ──────────────────────────────────────────
    case 'move_service': {
      const blocks = data.activities.filter(a => a.serviceId === command.serviceId);
      if (!blocks.length) fail('Este pacote não tem blocos. Recarregue a página.');
      if (blocks.every(isStartedActivity)) fail('Todos os blocos deste pacote já começaram: nenhum se move com o pacote.');
      const result = planPackageMove(data.activities, data.dependencies, command.serviceId, command.deltaDays, calendar);
      if (!result.applied) {
        const limiter = result.limiter;
        const a = limiter && data.activities.find(x => x.id === limiter.activityId);
        const p = limiter && data.activities.find(x => x.id === limiter.predecessorId);
        fail(
          a && p
            ? `Não dá para antecipar: ${label(data, a)} já começa logo depois de ${label(data, p)}.`
            : 'O pacote já está nessas datas.',
        );
      }
      pushChanged(mutation, result.changed, now);
      mutation.summary = { applied: result.applied, moved: result.moved.length, kept: result.kept.length, pushed: result.pushed };
      return mutation;
    }
    case 'edit_service': {
      const { type: _type, workId: _work, ...edit } = command;
      const plan = planPackageEdit(data, edit, { workId, now, newId: context.newId });
      if (plan.changed.length) {
        // Regra 11: antes de mexer nas datas, a foto automática do cronograma.
        if (data.baselines.length >= LOB_LIMITS.baselines)
          fail(`A obra já tem ${LOB_LIMITS.baselines} linhas de base. Exclua alguma antes de editar o pacote.`);
        const name = automaticBaselineName(data, `Antes da edição do pacote ${formatDate(today)}`);
        mutation.insert.baselines.push(snapshotBaseline(data, name, true, context));
      }
      mutation.delete.dependencies.push(...plan.remove);
      mutation.insert.dependencies.push(...plan.insert);
      mutation.update.dependencies.push(...plan.update);
      pushChanged(mutation, plan.changed, now);
      mutation.summary = {
        changedBlocks: plan.changedBlocks,
        pushed: plan.pushed,
        kept: plan.kept.length,
        linksAdded: plan.insert.length,
        linksRemoved: plan.remove.length,
        linksUpdated: plan.update.length,
      };
      return mutation;
    }
    case 'revert_service_edit': {
      const known = byId(data.activities);
      const deps = byId(data.dependencies);
      for (const item of command.items) if (!known.has(item.activityId)) fail('Um dos blocos não existe mais. Recarregue a página.');
      for (const item of command.items) checkDuration(data, known.get(item.activityId)!.serviceId, item.durationDays);
      for (const id of [...command.links.remove, ...command.links.update.map(u => u.dependencyId)])
        if (!deps.has(id)) fail('Uma das ligações mudou desde a edição. Recarregue a página e use a linha de base automática.');
      for (const d of command.links.restore) {
        if (deps.has(d.id)) fail('Uma das ligações já voltou. Recarregue a página.');
        if (!known.has(d.predecessorId) || !known.has(d.successorId)) fail('Um dos blocos não existe mais. Recarregue a página.');
      }
      const removed = new Set(command.links.remove);
      const lags = new Map(command.links.update.map(u => [u.dependencyId, u]));
      // As ligações que voltam passam pelas mesmas regras de add_dependency (27/11/2026): entre a edição e o
      // Desfazer outra pessoa pode ter ligado os mesmos blocos, e devolver às cegas gravaria ciclo ou par
      // repetido em silêncio. A data original vale (o script do Prevision separa as ligações por ela), mas
      // nunca no futuro: ela vem do navegador.
      let current = data.dependencies.filter(d => !removed.has(d.id));
      const restored: LobDependency[] = [];
      for (const d of command.links.restore) {
        const pred = known.get(d.predecessorId)!;
        const succ = known.get(d.successorId)!;
        if (pred.id === succ.id) fail('Uma das ligações a desfazer liga o bloco a ele mesmo. Recarregue a página.');
        if (current.some(x => x.predecessorId === pred.id && x.successorId === succ.id))
          fail(
            `A ligação ${label(data, pred)} → ${label(data, succ)} já existe de novo. Recarregue a página e use a linha de base automática.`,
          );
        if (wouldCycle(current, pred.id, succ.id))
          fail(
            `Devolver ${label(data, pred)} → ${label(data, succ)} fecharia um ciclo. Recarregue a página e use a linha de base automática.`,
          );
        const original = d.createdAt ? Date.parse(d.createdAt) : NaN;
        const createdAt = Number.isFinite(original) && original <= Date.parse(now) ? new Date(original).toISOString() : now;
        const dependency: LobDependency = { ...d, workId, type: linkTypeOf(d), createdAt };
        restored.push(dependency);
        current = [...current, dependency];
      }
      const finalDeps = current.map(d => {
        const u = lags.get(d.id);
        return u ? { ...d, lagDays: u.lagDays, type: u.type ?? linkTypeOf(d) } : d;
      });
      mutation.delete.dependencies.push(...command.links.remove);
      mutation.insert.dependencies.push(...restored);
      mutation.update.dependencies.push(...finalDeps.filter(d => lags.has(d.id)));
      const wanted = byId(command.items.map(i => ({ id: i.activityId, ...i })));
      const dated = data.activities.map(a => {
        const w = wanted.get(a.id);
        return w ? { ...a, start: nextWorkday(w.start, calendar), durationDays: w.durationDays } : a;
      });
      pushChanged(
        mutation,
        dated.filter((a, i) => a.start !== data.activities[i].start || a.durationDays !== data.activities[i].durationDays),
        now,
      );
      pushChanged(mutation, cascade(dated, finalDeps, calendar), now);
      mutation.update.activities = mutation.update.activities.filter(a => {
        const current = known.get(a.id)!;
        return current.start !== a.start || current.durationDays !== a.durationDays;
      });
      if (!mutation.update.activities.length && !removed.size && !restored.length && !lags.size) fail('Nada a desfazer.');
      return mutation;
    }
    case 'revert_changes':
      return planRevertChanges(data, command, mutation, context);
  }
  return fail('Comando desconhecido.');
}

// ─── Desfazer e refazer de tudo (16/12/2026) ─────────────────────────────────────

/** Carimbo original quando é uma data válida e não está no futuro (vem do navegador); senão, agora. O script das
 * ligações do Prevision separa as da importação pela data de criação: devolver a original mantém isso. */
function keptStamp(value: string, now: string) {
  const original = Date.parse(value);
  return Number.isFinite(original) && original <= Date.parse(now) ? new Date(original).toISOString() : now;
}
/** Igualdade de duas linhas fora do carimbo de alteração, para não gravar o que já está igual. */
function sameRow<T extends object>(a: T, b: T, ignore: string[] = ['updatedAt']) {
  const clean = (row: T) =>
    JSON.stringify(
      Object.entries(row)
        .filter(([key, value]) => value !== undefined && !ignore.includes(key))
        .sort(([x], [y]) => x.localeCompare(y)),
    );
  return clean(a) === clean(b);
}

/** O desfazer ou o refazer de um comando (`revert_changes`): confere cada linha contra a obra de agora e grava tudo
 * numa operação só, ou recusa inteiro com o motivo. Regras (modelo aprovado de 16/12/2026):
 * - toda linha é desta obra; a que volta a existir ainda não existe, a que muda ou sai ainda existe;
 * - bloco já medido não sai (regra 13), com o pacote e o local na mensagem; as datas reais que a medição preencheu
 *   não se apagam;
 * - pacote só sai sem blocos e sem custo apropriado; lançamento só sai sem blocos ligados a ele;
 * - bloco que volta ou muda aponta para pacote e local que existem (ou voltam no mesmo comando), sem repetir
 *   pacote × local, e para um lançamento que existe;
 * - ligação com as duas pontas presentes, sem par repetido e sem fechar ciclo;
 * - os limites de sempre (blocos e pacotes por obra) e nome de pacote único;
 * - depois, a rede é recalculada só para a frente (`cascade`, ou `applyCalendar` se o calendário muda). O calendário
 *   volta sem linha de base automática: a do `set_calendar` original já guardou o cronograma de antes. */
function planRevertChanges(
  data: LobData,
  command: Extract<LobCommand, { type: 'revert_changes' }>,
  mutation: LobMutation,
  context: LobContext,
): LobMutation {
  const { workId } = command;
  const now = context.now;
  const prefix = `Não dá para ${command.direction === 'undo' ? 'desfazer' : 'refazer'} "${command.label}"`;
  const stale = `${prefix}: a Linha de Balanço mudou depois (outra pessoa ou outra aba). Recarregue a página.`;

  // 1. Cada linha é desta obra; as que voltam não existem, as que mudam ou saem existem.
  const tables = [
    ['services', command.services, data.services],
    ['launches', command.launches, data.launches],
    ['activities', command.activities, data.activities],
    ['dependencies', command.dependencies, data.dependencies],
  ] as const;
  for (const [, changes, current] of tables) {
    const known = new Set<string>(current.map(r => r.id));
    for (const row of [...changes.insert, ...changes.update]) if (row.workId !== workId) fail('Um dos registros é de outra obra.');
    if (changes.insert.some(r => known.has(r.id))) fail(stale);
    if (changes.update.some(r => !known.has(r.id)) || changes.remove.some(id => !known.has(id))) fail(stale);
  }

  // 2. O estado final, aplicado na memória.
  const final = <T extends { id: string }>(current: T[], changes: LobRowChanges<T>, adjust: (row: T, before?: T) => T = row => row) => {
    const removed = new Set(changes.remove);
    const updates = new Map(changes.update.map(r => [r.id, r]));
    return [
      ...current.filter(r => !removed.has(r.id)).map(r => (updates.has(r.id) ? adjust(updates.get(r.id)!, r) : r)),
      ...changes.insert.map(r => adjust(r)),
    ];
  };
  const measured = new Set(data.items.map(i => i.activityId));
  const calendarChanges = !!command.calendar && !sameLobCalendar(data.calendar, command.calendar);
  const calendar = calendarChanges ? command.calendar : data.calendar;
  const services = final(data.services, command.services, (row, before) => ({
    ...row,
    createdAt: before ? before.createdAt : keptStamp(row.createdAt, now),
    updatedAt: now,
  }));
  const launches = final(data.launches, command.launches, (row, before) => ({
    ...row,
    launchedAt: before ? before.launchedAt : keptStamp(row.launchedAt, now),
  }));
  const activities = final(data.activities, command.activities, (row, before) => {
    const next: LobActivity = {
      ...row,
      start: nextWorkday(row.start, calendar),
      createdAt: before ? before.createdAt : keptStamp(row.createdAt, now),
      updatedAt: now,
    };
    // As datas reais que a medição preencheu ficam (regra 22): o desfazer não apaga o que foi medido.
    if (before && measured.has(before.id)) {
      if (!next.actualStart && before.actualStart) next.actualStart = before.actualStart;
      if (!next.actualFinish && before.actualFinish) next.actualFinish = before.actualFinish;
    }
    return next;
  });
  const dependencies = final(data.dependencies, command.dependencies, (row, before) => ({
    ...row,
    createdAt: before ? before.createdAt : keptStamp(row.createdAt, now),
  }));
  const serviceById = byId(services);
  const localById = byId(data.locals);
  const activityById = byId(activities);
  const blockName = (a: Pick<LobActivity, 'serviceId' | 'localId'>) =>
    `${serviceById.get(a.serviceId)?.name ?? data.services.find(s => s.id === a.serviceId)?.name ?? 'Serviço'} · ${
      a.localId === null ? 'obra inteira' : (localById.get(a.localId)?.name ?? 'local')
    }`;

  // 3. Blocos: medido não sai; quem volta ou muda aponta para pacote, local e lançamento que existem.
  const lockedNames = command.activities.remove
    .filter(id => measured.has(id))
    .map(id => blockName(data.activities.find(a => a.id === id)!));
  if (lockedNames.length)
    fail(
      `${prefix}: ${someLabels(lockedNames)} ${lockedNames.length === 1 ? 'já foi medido e não pode' : 'já foram medidos e não podem'} ser ${
        lockedNames.length === 1 ? 'excluído' : 'excluídos'
      } (regra 13). Exclua a medição antes, ou deixe como está.`,
    );
  if (activities.length > LOB_LIMITS.activities) fail(`A obra passaria de ${LOB_LIMITS.activities} blocos.`);
  const launchIds = new Set(launches.map(l => l.id));
  const pairs = new Set<string>();
  for (const a of activities) {
    const key = `${a.serviceId}|${a.localId}`;
    if (pairs.has(key)) fail(`${prefix}: ${blockName(a)} já existe de novo. Recarregue a página.`);
    pairs.add(key);
  }
  for (const a of [...command.activities.insert, ...command.activities.update]) {
    if (!serviceById.has(a.serviceId) || (a.localId !== null && !localById.has(a.localId)) || (a.launchId && !launchIds.has(a.launchId)))
      fail(stale);
    // As mesmas travas do marco que os outros comandos (0079): pacote de marco ⇔ duração zero; obra inteira só no marco.
    const service = serviceById.get(a.serviceId)!;
    if (!!service.milestone !== (a.durationDays === 0) || (a.localId === null && !service.milestone)) fail(stale);
  }

  // 4. Pacotes: nome único; o que sai não tem blocos nem custo apropriado.
  if (services.length > LOB_LIMITS.services) fail(`A obra aceita no máximo ${LOB_LIMITS.services} serviços.`);
  const names = new Set<string>();
  for (const service of services) {
    const key = normalizeName(service.name);
    if (names.has(key)) fail(`${prefix}: já existe outro pacote chamado "${service.name}". Recarregue a página.`);
    names.add(key);
  }
  for (const id of command.services.remove) {
    const service = data.services.find(s => s.id === id)!;
    if (activities.some(a => a.serviceId === id))
      fail(`${prefix}: o pacote "${service.name}" ganhou blocos depois. Exclua-os antes, ou deixe como está.`);
    if (data.costs.some(c => c.serviceId === id))
      fail(`${prefix}: o pacote "${service.name}" já tem custo apropriado. Tire o custo dele na visão Custos antes.`);
  }
  // Lançamento só sai sem blocos ligados a ele.
  for (const id of command.launches.remove) if (activities.some(a => a.launchId === id)) fail(stale);

  // 5. Ligações: as dos blocos que saem saem junto (como ao excluir um bloco); as que voltam ou mudam têm as duas
  // pontas, não repetem par e não fecham ciclo.
  const removedActivities = new Set(command.activities.remove);
  const orphan = dependencies.filter(d => removedActivities.has(d.predecessorId) || removedActivities.has(d.successorId));
  const touched = new Set([...command.dependencies.insert, ...command.dependencies.update].map(d => d.id));
  if (orphan.some(d => touched.has(d.id))) fail(stale);
  const orphanIds = new Set(orphan.map(d => d.id));
  const links = dependencies.filter(d => !orphanIds.has(d.id));
  const linkPairs = new Set<string>();
  for (const d of links) {
    const pred = activityById.get(d.predecessorId);
    const succ = activityById.get(d.successorId);
    if (!pred || !succ) fail(stale);
    if (d.predecessorId === d.successorId) fail(`${prefix}: uma das ligações liga o bloco a ele mesmo. Recarregue a página.`);
    const key = `${d.predecessorId}|${d.successorId}`;
    if (linkPairs.has(key)) fail(`${prefix}: a ligação ${blockName(pred!)} → ${blockName(succ!)} já existe de novo. Recarregue a página.`);
    linkPairs.add(key);
  }
  const remaining = activities.filter(a => !removedActivities.has(a.id));
  if (topologicalActivities(remaining, links).length !== remaining.length) {
    // Há ciclo: acha a ligação do comando que o fecha, para a mensagem dizer qual.
    let base = links.filter(d => !touched.has(d.id));
    for (const d of links.filter(x => touched.has(x.id))) {
      if (wouldCycle(base, d.predecessorId, d.successorId))
        fail(
          `${prefix}: a ligação ${blockName(activityById.get(d.predecessorId)!)} → ${blockName(activityById.get(d.successorId)!)} fecharia um ciclo. Recarregue a página.`,
        );
      base = [...base, d];
    }
    fail(`${prefix}: as ligações fechariam um ciclo. Recarregue a página.`);
  }

  // 6. O calendário, sem linha de base automática; as linhas de base antigas ganham o término pelo calendário de
  // antes, como no `set_calendar`.
  if (calendarChanges) {
    mutation.calendar = { value: command.calendar!, updatedBy: context.actorId, updatedAt: now };
    for (const baseline of data.baselines) {
      if (baseline.snapshot.every(e => e.finish)) continue;
      mutation.update.baselines.push({
        ...baseline,
        snapshot: baseline.snapshot.map(e => (e.finish ? e : { ...e, finish: activityFinish(e, data.calendar) })),
      });
    }
  }

  // 7. A rede só para a frente, como em todo comando; quem a cascata mexe entra na gravação.
  const moved = new Map(
    (calendarChanges ? applyCalendar(remaining, links, calendar) : cascade(remaining, links, calendar)).map(a => [a.id, a]),
  );
  const scheduled = (a: LobActivity): LobActivity => {
    const m = moved.get(a.id);
    return m ? { ...a, start: m.start, updatedAt: now } : a;
  };
  const currentActivity = byId(data.activities);
  const inserted = new Set(command.activities.insert.map(a => a.id));
  const updated = new Set(command.activities.update.map(a => a.id));
  for (const a of remaining) {
    const next = scheduled(a);
    if (inserted.has(a.id)) mutation.insert.activities.push(next);
    else if (updated.has(a.id) || moved.has(a.id)) {
      const before = currentActivity.get(a.id)!;
      if (!sameRow(before, next)) mutation.update.activities.push(next);
    }
  }
  mutation.delete.activities.push(...command.activities.remove);

  const pick = <T extends { id: string }>(rows: T[], changes: LobRowChanges<T>, current: T[]) => {
    const ids = new Set(changes.insert.map(r => r.id));
    const updates = new Set(changes.update.map(r => r.id));
    const was = byId(current);
    return {
      insert: rows.filter(r => ids.has(r.id)),
      update: rows.filter(r => updates.has(r.id) && !sameRow(was.get(r.id)!, r)),
    };
  };
  const svc = pick(services, command.services, data.services);
  const lch = pick(launches, command.launches, data.launches);
  const dep = pick(links, command.dependencies, data.dependencies);
  mutation.insert.services.push(...svc.insert);
  mutation.update.services.push(...svc.update);
  mutation.delete.services.push(...command.services.remove);
  mutation.insert.launches.push(...lch.insert);
  mutation.update.launches.push(...lch.update);
  mutation.delete.launches.push(...command.launches.remove);
  mutation.insert.dependencies.push(...dep.insert);
  mutation.update.dependencies.push(...dep.update);
  mutation.delete.dependencies.push(...new Set([...command.dependencies.remove, ...orphanIds]));

  const writes =
    !!mutation.calendar ||
    [mutation.insert, mutation.update].some(set => Object.values(set).some(list => list.length > 0)) ||
    Object.values(mutation.delete).some(list => list.length > 0);
  if (!writes) fail(command.direction === 'undo' ? 'Nada a desfazer: a obra já está assim.' : 'Nada a refazer: a obra já está assim.');
  return mutation;
}

/** As linhas de blocos, ligações, pacotes e lançamentos que a gravação cria, muda ou exclui, e se ela grava o
 * calendário (16/12/2026): a rota devolve junto da obra, e a tela calcula o desfazer só sobre elas. Sem isso, o
 * que outra pessoa mudou desde a última leitura da tela entraria na diferença e o desfazer o levaria embora. */
export function lobMutationTouched(mutation: LobMutation): LobTouched {
  const ids = (table: 'activities' | 'dependencies' | 'services' | 'launches') => [
    ...new Set([...mutation.insert[table].map(r => r.id), ...mutation.update[table].map(r => r.id), ...mutation.delete[table]]),
  ];
  return {
    activities: ids('activities'),
    dependencies: ids('dependencies'),
    services: ids('services'),
    launches: ids('launches'),
    calendar: !!mutation.calendar,
  };
}

// ─── A mesma gravação, na memória ───────────────────────────────────────────────

/** Comandos de datas (mover, esticar, devolver): a tela aplica na hora, com as mesmas regras
 * (`planLobCommand`), e o servidor responde só com os blocos que gravou, sem reler a obra. Excluir
 * vários blocos e "Remover folgas" (02/12/2026) ficam de fora: um apaga linhas e o outro grava linha de
 * base, então seguem o caminho completo e a resposta traz a obra inteira. */
export const LOB_SCHEDULE_COMMANDS = [
  'update_activity',
  'set_activity_dates',
  'move_service',
] as const satisfies readonly LobCommand['type'][];
export type LobScheduleCommand = Extract<LobCommand, { type: (typeof LOB_SCHEDULE_COMMANDS)[number] }>;
export const isLobScheduleCommand = (command: LobCommand): command is LobScheduleCommand =>
  (LOB_SCHEDULE_COMMANDS as readonly string[]).includes(command.type);
/** Resposta enxuta de um comando de datas: só os blocos gravados, já com o carimbo do servidor. */
export interface LobScheduleResponse {
  available: true;
  partial: true;
  activities: LobActivity[];
}
const SCHEDULE_FIELDS = ['start', 'durationDays', 'notes', 'actualStart', 'actualFinish'] as const;
/** Verdadeiro quando o que o servidor gravou é o que a tela já tinha aplicado: os mesmos blocos, com
 * as mesmas datas, duração, observação e datas reais. O carimbo de hora não entra na conta. */
export function sameScheduleResult(predicted: LobActivity[], saved: LobActivity[]): boolean {
  if (predicted.length !== saved.length) return false;
  const expected = byId(predicted);
  return saved.every(a => {
    const p = expected.get(a.id);
    return !!p && SCHEDULE_FIELDS.every(field => (p[field] ?? undefined) === (a[field] ?? undefined));
  });
}
/** Os blocos da obra com os alterados por cima. Quem não mudou continua o MESMO objeto: o gráfico
 * usa isso para redesenhar só as linhas afetadas. */
export function mergeActivities(activities: LobActivity[], changed: LobActivity[]): LobActivity[] {
  if (!changed.length) return activities;
  const updates = byId(changed);
  return activities.map(a => updates.get(a.id) ?? a);
}

/** Fim exclusivo, exportado para a tela não recalcular com outra regra. */
export { activityEnd };
