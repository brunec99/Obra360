import {
  DEFAULT_SUPPLY_KINDS,
  MAPPING_SOURCE_LABELS,
  serviceKey,
  stagesInOrder,
  type MissingStandardActivity,
  type RecipeExceptionCommand,
  type RecipeExceptionMode,
  type ResolvedService,
  type ServiceStandardsCommand,
  type StandardActivity,
  type SupplyCatalog,
  type SupplyItem,
  type SupplyKind,
  type SupplyRow,
  type SupplySituation,
  type SupplyWorkResponse,
  type WorkStandardStatus,
} from '@/domain/supply';

/** Regras de tela do cronograma de suprimentos na Linha de Balanço (15/12/2026, modelo aprovado "Cronograma de
 * suprimentos"), sem React: o aviso "Faltam atividades do macrofluxo padrão" (D6), a seção "Suprimentos" do painel
 * do bloco (regras 3 e 7) e as opções do campo "Atividade padrão" do editor de fluxo (regra 4). A conta é a do
 * servidor (`src/domain/supply.ts`); aqui só se escolhe o que mostrar e se montam os comandos. */

export type SupplyWorkData = Extract<SupplyWorkResponse, { available: true }>;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const KIND_ORDER: Record<SupplyKind, number> = { eqp: 0, mat: 1, mo: 2 };

/** Cor da etiqueta do tipo de insumo: as mesmas do Quadro de Restrições (`TAG_TONE`), o EQP em destaque. */
export const KIND_TONE: Record<SupplyKind, string> = {
  mat: 'bg-sky-50 text-sky-800 ring-sky-200',
  eqp: 'bg-fuchsia-50 text-fuchsia-800 ring-fuchsia-200',
  mo: 'bg-violet-50 text-violet-800 ring-violet-200',
};

/** Cor da situação da contratação (regra 12), da pior para a melhor. */
export const SITUATION_TONE: Record<SupplySituation, string> = {
  atrasada: 'bg-rose-50 text-rose-800 ring-rose-200',
  urgente: 'bg-amber-50 text-amber-900 ring-amber-200',
  proximos_90: 'bg-sky-50 text-sky-800 ring-sky-200',
  programada: 'bg-slate-50 text-slate-700 ring-slate-200',
  andamento: 'bg-indigo-50 text-indigo-800 ring-indigo-200',
  contratada: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  iniciado: 'bg-slate-100 text-slate-600 ring-slate-200',
  sem_data: 'bg-white italic text-slate-500 ring-slate-300',
};

/** O nome no meio da frase: "Grua" vira "grua"; sigla ("PVC", "EAP") fica como está. */
export const inlineName = (name: string) => (/^\p{Lu}\p{Ll}/u.test(name) ? name[0].toLowerCase() + name.slice(1) : name);

// ─── Aviso da Linha de Balanço (D6) ─────────────────────────────────────────────

/** O aviso aparece para obra do cronograma (D7) com algo a resolver: atividade que falta, serviço sem ligação ou
 * obra sem calendário. */
export const showStandardsWarning = (status: WorkStandardStatus) =>
  status.inSchedule && (status.missing.length > 0 || status.calendarMissing || status.unmappedServices > 0);

/** Compras sem data na obra (`hasDate: false`), só material e equipamento como o cronograma abre (D8):
 * equipamento primeiro, depois na ordem do cadastro. */
export function undatedRows(rows: readonly SupplyRow[], catalog: Pick<SupplyCatalog, 'items'>): SupplyRow[] {
  const order = new Map(catalog.items.map(i => [i.id, i.orderIndex]));
  return rows
    .filter(r => !r.hasDate && DEFAULT_SUPPLY_KINDS.includes(r.kind))
    .sort(
      (a, b) =>
        KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
        (order.get(a.itemId) ?? 0) - (order.get(b.itemId) ?? 0) ||
        a.itemName.localeCompare(b.itemName, 'pt-BR') ||
        a.front.localeCompare(b.front, 'pt-BR'),
    );
}

/** A linha do aviso fechado: "Faltam 28 atividades do macrofluxo padrão nesta Linha de Balanço · 4 compras sem data
 * (grua, elevador cremalheira, balancim, …)". Sem atividade faltando, só o que houver (serviços sem ligação,
 * calendário). */
export function warningSummary(data: Pick<SupplyWorkData, 'work' | 'rows' | 'catalog'>, names = 3): string {
  const { status } = data.work;
  const parts: string[] = [];
  const missing = status.missing.length;
  if (missing)
    parts.push(
      missing === 1
        ? 'Falta 1 atividade do macrofluxo padrão nesta Linha de Balanço'
        : `Faltam ${missing} atividades do macrofluxo padrão nesta Linha de Balanço`,
    );
  const undated = undatedRows(data.rows, data.catalog);
  if (undated.length) {
    const list = [...new Set(undated.map(r => inlineName(r.itemName)))];
    const shown = list.slice(0, names).join(', ') + (list.length > names ? ', …' : '');
    parts.push(`${plural(undated.length, 'compra sem data', 'compras sem data')} (${shown})`);
  }
  if (status.unmappedServices)
    parts.push(
      `${plural(status.unmappedServices, 'serviço sem ligação', 'serviços sem ligação')}${missing ? '' : ' ao macrofluxo padrão'}`,
    );
  if (status.calendarMissing) parts.push('obra sem calendário cadastrado');
  const text = parts.join(' · ');
  return text ? text[0].toUpperCase() + text.slice(1) : '';
}

/** As atividades que faltam, por etapa da obra, na ordem do macrofluxo; etapa fora do cadastro vai para o fim. */
export function missingByStage(
  status: Pick<WorkStandardStatus, 'missing'>,
  activities: readonly StandardActivity[],
): { stage: string; activities: MissingStandardActivity[] }[] {
  const order = stagesInOrder(activities);
  const groups = new Map<string, MissingStandardActivity[]>();
  for (const a of status.missing) groups.set(a.stage, [...(groups.get(a.stage) ?? []), a]);
  const rank = (stage: string) => {
    const at = order.indexOf(stage);
    return at < 0 ? order.length : at;
  };
  return [...groups.entries()]
    .map(([stage, list], i) => ({ stage, activities: list, i }))
    .sort((a, b) => rank(a.stage) - rank(b.stage) || a.i - b.i)
    .map(({ stage, activities: list }) => ({ stage, activities: list }));
}

export interface MissingItemChip {
  itemId: string;
  itemName: string;
  kind: SupplyKind;
  /** A contratação deste insumo (na frente desta atividade) está sem data: nenhuma atividade da obra que o leva
   * tem bloco. Falso = outra atividade da obra já dá a data. */
  undated: boolean;
}

/** Os insumos que a atividade daria data, com a marca de quais ficam sem data por causa da falta. */
export function missingItemChips(activity: MissingStandardActivity, rows: readonly SupplyRow[]): MissingItemChip[] {
  return activity.items.map(item => {
    const row = rows.find(r => r.itemId === item.itemId && r.missingActivities.some(m => m.activityId === activity.activityId));
    return { ...item, undated: !row || !row.hasDate };
  });
}

// ─── Campo "Atividade padrão" (editor de fluxo e painel do bloco) ───────────────

export interface ActivityOption {
  id: string;
  label: string;
}

/** "EST · Estrutura de concreto"; sem sigla, só o nome. */
export const activityLabel = (a: Pick<StandardActivity, 'code' | 'name'>) => (a.code ? `${a.code} · ${a.name}` : a.name);

/** As atividades ativas, por etapa e na ordem do macrofluxo, para a lista com grupos. A atividade escolhida que
 * ficou inativa (ou saiu do cadastro) vira `orphan`, para o campo não perder o valor sem avisar. */
export function activityGroups(
  activities: readonly StandardActivity[],
  currentId?: string,
): { groups: { stage: string; options: ActivityOption[] }[]; orphan?: ActivityOption } {
  const active = activities.filter(a => a.active).sort((a, b) => a.orderIndex - b.orderIndex || a.name.localeCompare(b.name, 'pt-BR'));
  const byStage = new Map<string, ActivityOption[]>();
  for (const stage of stagesInOrder(active)) byStage.set(stage, []);
  for (const a of active) byStage.get(a.stage)?.push({ id: a.id, label: activityLabel(a) });
  const groups = [...byStage.entries()].filter(([, options]) => options.length).map(([stage, options]) => ({ stage, options }));
  if (!currentId || active.some(a => a.id === currentId)) return { groups };
  const known = activities.find(a => a.id === currentId);
  return {
    groups,
    orphan: { id: currentId, label: known ? `${activityLabel(known)} (inativa)` : 'Atividade que saiu do cadastro' },
  };
}

// ─── Seção "Suprimentos" do painel do bloco (regras 3 e 7) ──────────────────────

/** Valores do campo do de-para no painel: vazio apaga a ligação gravada na obra (volta ao fluxo ou à sugestão). */
export const NO_LINK = '';
export const OUTSIDE = '__fora';

export interface ServiceStandardView {
  resolved?: ResolvedService;
  /** A atividade que vale para a conta (gravada na obra ou pelo fluxo). */
  activity?: StandardActivity;
  /** O valor do campo: a atividade, `OUTSIDE` ou `NO_LINK`. */
  value: string;
  /** De onde vem a ligação, no texto da tela. */
  sourceLabel: string;
  /** A sugestão pelo nome, quando nada vale ainda (só vale depois de confirmada, regra 3). */
  suggestion?: StandardActivity;
  /** A atividade está marcada como "não se aplica nesta obra". */
  excluded: boolean;
}

/** O de-para de um serviço da Linha de Balanço, pelo id e, se a obra mudou desde a leitura, pelo nome. */
export function serviceStandard(data: Pick<SupplyWorkData, 'services' | 'catalog' | 'work'>, service: { id: string; name: string }) {
  const key = serviceKey(service.name);
  const resolved = data.services.find(s => s.id === service.id) ?? data.services.find(s => s.key === key);
  const activity = resolved?.activityId ? data.catalog.activities.find(a => a.id === resolved.activityId) : undefined;
  const suggestion =
    resolved?.source === 'sugestao' && resolved.suggestionId
      ? data.catalog.activities.find(a => a.id === resolved.suggestionId)
      : undefined;
  const value = !resolved
    ? NO_LINK
    : resolved.outside
      ? OUTSIDE
      : resolved.activityId && (resolved.source === 'manual' || resolved.source === 'fluxo')
        ? resolved.activityId
        : NO_LINK;
  const sourceLabel = !resolved
    ? MAPPING_SOURCE_LABELS.nenhuma
    : resolved.outside
      ? 'Fora do padrão'
      : MAPPING_SOURCE_LABELS[resolved.source];
  const excluded = !!activity && data.work.status.excluded.some(e => e.activityId === activity.id);
  return { resolved, activity, value, sourceLabel, suggestion, excluded } satisfies ServiceStandardView;
}

/** O comando do de-para para UM serviço: atividade, fora do padrão (`null`) ou sem ligação (`undefined`, que o
 * JSON manda como campo ausente: apaga a ligação gravada). */
export function standardsCommand(workId: string, serviceName: string, value: string): ServiceStandardsCommand {
  const activityId = value === OUTSIDE ? null : value === NO_LINK ? undefined : value;
  return { workId, links: [{ serviceName, activityId }] };
}

export interface ActivityItemLine {
  itemId: string;
  name: string;
  kind: SupplyKind;
  /** `recipe` = do cadastro da atividade (todas as obras); `added` = acrescentado só nesta obra; `removed` = do
   * cadastro, tirado só nesta obra. */
  mode: 'recipe' | 'added' | 'removed';
  /** A contratação do insumo nesta obra que conta com este serviço (ou com a atividade, quando o serviço não tem
   * bloco). Ausente nos tirados. */
  row?: SupplyRow;
}

/** Os insumos que a atividade leva NESTA obra (regra 7): o cadastro com as exceções da obra, cada um com a sua
 * contratação. Insumo inativo fica de fora, como na conta. */
export function activityItemLines(
  data: Pick<SupplyWorkData, 'catalog' | 'exceptions' | 'rows'>,
  activityId: string,
  serviceId: string,
): ActivityItemLine[] {
  const items = new Map(data.catalog.items.filter(i => i.active).map(i => [i.id, i]));
  const base = new Set(data.catalog.recipe.filter(r => r.activityId === activityId && items.has(r.itemId)).map(r => r.itemId));
  const mine = data.exceptions.filter(e => e.activityId === activityId && items.has(e.itemId));
  const added = new Set(mine.filter(e => e.mode === 'add' && !base.has(e.itemId)).map(e => e.itemId));
  const removed = new Set(mine.filter(e => e.mode === 'remove' && base.has(e.itemId)).map(e => e.itemId));
  const rowOf = (itemId: string) =>
    data.rows.find(r => r.itemId === itemId && r.activities.some(a => a.services.some(s => s.serviceId === serviceId))) ??
    data.rows.find(
      r =>
        r.itemId === itemId &&
        (r.activities.some(a => a.activityId === activityId) || r.missingActivities.some(m => m.activityId === activityId)),
    );
  return [...base, ...added]
    .map(id => items.get(id)!)
    .sort((a, b) => a.orderIndex - b.orderIndex || a.name.localeCompare(b.name, 'pt-BR'))
    .map(item => {
      const mode = removed.has(item.id) ? 'removed' : added.has(item.id) ? 'added' : 'recipe';
      const row = mode === 'removed' ? undefined : rowOf(item.id);
      return { itemId: item.id, name: item.name, kind: item.kind, mode, ...(row ? { row } : {}) } satisfies ActivityItemLine;
    });
}

/** Insumos ativos que ainda dá para acrescentar só nesta obra: os que a atividade não leva. */
export function addableItems(catalog: Pick<SupplyCatalog, 'items'>, lines: readonly ActivityItemLine[]): SupplyItem[] {
  const taken = new Set(lines.map(l => l.itemId));
  return catalog.items
    .filter(i => i.active && !taken.has(i.id))
    .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.name.localeCompare(b.name, 'pt-BR'));
}

/** A exceção a gravar: acrescentar, tirar, ou apagar a que existe (`null`, volta ao cadastro). */
export const exceptionCommand = (
  workId: string,
  activityId: string,
  itemId: string,
  mode: RecipeExceptionMode | null,
): RecipeExceptionCommand => ({ workId, activityId, itemId, mode });
