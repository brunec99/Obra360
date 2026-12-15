import { formatDate } from '@/shared/format';
import {
  normalizeStandardActivityInput,
  normalizeText,
  stagesInOrder,
  type ResolvedService,
  type ServiceStandardsCommand,
  type StandardActivity,
  type StandardActivityInput,
  type SupplyWorkResponse,
  type WorkStandardStatus,
} from '@/domain/supply';

/** Parte pura de Configurações › Macrofluxo padrão (cronograma de suprimentos, 15/12/2026, Tela 4 do modelo aprovado
 * e regras 2 e 3 de `src/domain/supply.ts`): as atividades padrão agrupadas por etapa, a ordem, o formulário, o
 * de-para de uma obra e a comparação entre as obras do cronograma. Sem rede nem tela (coberta por
 * tests/standard-activities.test.ts); a tela é `standard-activities.tsx`. */

// ─── Atividades padrão ─────────────────────────────────────────────────────────

/** Ordem do macrofluxo: a ordem gravada e, no empate, o nome. */
export const byActivityOrder = (a: StandardActivity, b: StandardActivity) =>
  a.orderIndex - b.orderIndex || a.name.localeCompare(b.name, 'pt-BR');

export interface StageGroup {
  stage: string;
  activities: StandardActivity[];
}

/** As atividades por etapa da obra, as etapas na ordem do macrofluxo (`stagesInOrder`). */
export function activitiesByStage(activities: readonly StandardActivity[], options: { activeOnly?: boolean } = {}): StageGroup[] {
  const list = activities.filter(a => !options.activeOnly || a.active);
  return stagesInOrder(list).map(stage => ({ stage, activities: list.filter(a => a.stage === stage).sort(byActivityOrder) }));
}

/** "EST · Estrutura de concreto" (sem sigla, só o nome). */
export const activityLabel = (a: Pick<StandardActivity, 'code' | 'name'>) => (a.code ? `${a.code} · ${a.name}` : a.name);

/** Procura pela sigla ou pelo nome, sem diferença de acento; o grupo sem resultado sai. */
export function filterStageGroups(groups: readonly StageGroup[], query: string): StageGroup[] {
  const q = normalizeText(query);
  if (!q) return [...groups];
  return groups
    .map(g => ({ stage: g.stage, activities: g.activities.filter(a => normalizeText(`${a.code} ${a.name}`).includes(q)) }))
    .filter(g => g.activities.length);
}

/** O que a linha de inclusão ou de edição guarda. */
export interface ActivityForm {
  code: string;
  name: string;
  stage: string;
  active: boolean;
}
export const EMPTY_ACTIVITY_FORM: ActivityForm = { code: '', name: '', stage: '', active: true };
export const activityFormOf = (a: StandardActivity): ActivityForm => ({ code: a.code, name: a.name, stage: a.stage, active: a.active });

/** Confere o formulário com a MESMA regra da rota (`normalizeStandardActivityInput`) e o nome único do cadastro
 * (o banco compara sem maiúsculas). */
export function parseActivityForm(
  form: ActivityForm,
  activities: readonly StandardActivity[],
  editingId?: string,
): { ok: true; input: StandardActivityInput } | { ok: false; message: string } {
  try {
    const input = normalizeStandardActivityInput(form);
    const lower = input.name.toLowerCase();
    if (activities.some(a => a.id !== editingId && a.name.trim().toLowerCase() === lower))
      return { ok: false, message: `Já existe a atividade "${input.name}".` };
    return { ok: true, input };
  } catch (cause) {
    return { ok: false, message: cause instanceof Error ? cause.message : 'Atividade inválida.' };
  }
}

/** Ordem de uma atividade nova: logo depois da última da mesma etapa (sem repetir um número já usado); etapa nova
 * vai para o fim do macrofluxo. */
export function newActivityOrderIndex(activities: readonly StandardActivity[], stage: string): number {
  const all = activities.map(a => a.orderIndex);
  const inStage = activities.filter(a => a.stage === stage.trim()).map(a => a.orderIndex);
  if (!inStage.length) return (all.length ? Math.max(...all) : 0) + 10;
  const taken = new Set(all);
  let candidate = Math.max(...inStage) + 1;
  while (taken.has(candidate)) candidate++;
  return candidate;
}

/** Subir (−1) ou descer (+1) uma atividade DENTRO da etapa: troca a ordem com a vizinha. Se as duas têm o mesmo
 * número, renumera o macrofluxo inteiro de 10 em 10 na ordem nova. Devolve só o que muda (vazio = não anda). */
export function moveActivityPlan(
  activities: readonly StandardActivity[],
  id: string,
  direction: -1 | 1,
): { id: string; orderIndex: number }[] {
  const target = activities.find(a => a.id === id);
  if (!target) return [];
  const stage = activities.filter(a => a.stage === target.stage).sort(byActivityOrder);
  const at = stage.findIndex(a => a.id === id);
  const other = stage[at + direction];
  if (!other) return [];
  if (other.orderIndex !== target.orderIndex)
    return [
      { id: target.id, orderIndex: other.orderIndex },
      { id: other.id, orderIndex: target.orderIndex },
    ];
  const groups = activitiesByStage(activities).map(g => {
    if (g.stage !== target.stage) return g.activities;
    const list = [...g.activities];
    [list[at], list[at + direction]] = [list[at + direction], list[at]];
    return list;
  });
  return groups
    .flat()
    .map((a, i) => ({ id: a.id, orderIndex: (i + 1) * 10, before: a.orderIndex }))
    .filter(a => a.orderIndex !== a.before)
    .map(({ id: changed, orderIndex }) => ({ id: changed, orderIndex }));
}

// ─── De-para por obra (regra 3) ───────────────────────────────────────────────

/** Valores da lista "Atividade padrão" de cada serviço: o id da atividade, "fora do padrão" ou "sem ligação". */
export const OUTSIDE_VALUE = '__fora_do_padrao__';
export const NO_LINK_VALUE = '';

/** O que a lista mostra escolhido: a ligação que vale, "fora do padrão", a SUGESTÃO (pré-escolhida, mas ainda sem
 * valer: a tela marca a diferença) ou "sem ligação". */
export function serviceSelectValue(service: Pick<ResolvedService, 'activityId' | 'outside' | 'source' | 'suggestionId'>): string {
  if (service.outside) return OUTSIDE_VALUE;
  if (service.activityId) return service.activityId;
  if (service.source === 'sugestao' && service.suggestionId) return service.suggestionId;
  return NO_LINK_VALUE;
}

/** "— sem ligação" só aparece quando quer dizer alguma coisa: no serviço sem nada e no ligado na obra (apaga a
 * ligação gravada e o serviço volta ao fluxo lançado ou à sugestão). */
export const offersNoLink = (service: Pick<ResolvedService, 'source'>) => service.source === 'nenhuma' || service.source === 'manual';

/** A ligação a mandar para a rota pelo valor escolhido. "Sem ligação" vai sem `activityId` (o JSON não leva o
 * campo): a rota apaga a ligação gravada. */
export function linkForSelection(serviceName: string, value: string): ServiceStandardsCommand['links'][number] {
  if (value === OUTSIDE_VALUE) return { serviceName, activityId: null };
  if (value === NO_LINK_VALUE) return { serviceName, activityId: undefined };
  return { serviceName, activityId: value };
}

/** As sugestões ainda não confirmadas da obra, prontas para o "Confirmar as N sugestões". */
export function suggestionLinks(services: readonly ResolvedService[]): ServiceStandardsCommand['links'] {
  return services
    .filter(s => s.source === 'sugestao' && s.suggestionId)
    .map(s => ({ serviceName: s.name, activityId: s.suggestionId as string }));
}

/** Filtro "Só os sem ligação": nem ligado nem fora do padrão (a sugestão conta como sem ligação). */
export const isUnmapped = (s: Pick<ResolvedService, 'activityId' | 'outside'>) => !s.activityId && !s.outside;
export const filterServices = (services: readonly ResolvedService[], onlyUnmapped: boolean) =>
  onlyUnmapped ? services.filter(isUnmapped) : [...services];

export const blocksLabel = (blocks: number) => (blocks === 0 ? 'sem bloco' : blocks === 1 ? '1 bloco' : `${blocks} blocos`);

/** "02/08/2027 a 26/04/2028"; sem as duas datas, vazio. */
export const dateRangeText = (from?: string, to?: string) => (from && to ? `${formatDate(from)} a ${formatDate(to)}` : '');

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A linha de situação do de-para da obra. */
export function statusSummary(status: Pick<WorkStandardStatus, 'mappedServices' | 'outsideServices' | 'unmappedServices' | 'inSchedule'>) {
  return {
    text: [
      plural(status.mappedServices, 'serviço ligado', 'serviços ligados'),
      `${status.outsideServices} fora do padrão`,
      `${status.unmappedServices} sem ligação`,
    ].join(' · '),
    outOfSchedule: !status.inSchedule,
  };
}

// ─── Obras do cronograma (Onde aparece e Comparar obras) ─────────────────────────

/** Uma obra lida por `GET /api/suprimentos/obra`, só com o que as duas telas usam. */
export interface ScheduleWork {
  workId: string;
  code: string;
  name: string;
  inSchedule: boolean;
  services: ResolvedService[];
  /** Atividades que "não se aplicam" nesta obra. */
  excluded: string[];
}
export function scheduleWorkOf(response: Extract<SupplyWorkResponse, { available: true }>): ScheduleWork {
  return {
    workId: response.work.workId,
    code: response.work.code,
    name: response.work.name,
    inSchedule: response.work.status.inSchedule,
    services: response.services,
    excluded: response.work.status.excluded.map(e => e.activityId),
  };
}
export const byWorkCode = (a: Pick<ScheduleWork, 'code' | 'name'>, b: Pick<ScheduleWork, 'code' | 'name'>) =>
  a.code.localeCompare(b.code, 'pt-BR') || a.name.localeCompare(b.name, 'pt-BR');

export interface MappedServiceView {
  name: string;
  blocks: number;
  firstStart?: string;
  lastFinish?: string;
}
const mappedServices = (work: ScheduleWork, activityId: string): MappedServiceView[] =>
  work.services
    .filter(s => s.activityId === activityId)
    .map(s => ({ name: s.name, blocks: s.blocks, firstStart: s.firstStart, lastFinish: s.lastFinish }));

/** "Onde aparece" de uma atividade: em cada obra do cronograma, os serviços ligados a ela (com e sem bloco) e se
 * ela "não se aplica" ali. */
export function whereActivityAppears(activityId: string, works: readonly ScheduleWork[]) {
  return works
    .filter(w => w.inSchedule)
    .sort(byWorkCode)
    .map(w => ({
      workId: w.workId,
      code: w.code,
      name: w.name,
      excluded: w.excluded.includes(activityId),
      services: mappedServices(w, activityId),
    }));
}

export type CompareKind = 'par' | 'uma' | 'nenhuma';
export const COMPARE_FILTERS: readonly { id: 'todas' | CompareKind; label: string }[] = [
  { id: 'todas', label: 'Todas' },
  { id: 'par', label: 'Pares diretos' },
  { id: 'uma', label: 'Só em uma obra' },
  { id: 'nenhuma', label: 'Em nenhuma' },
];
export interface CompareRow {
  activity: StandardActivity;
  cells: { workId: string; excluded: boolean; services: MappedServiceView[] }[];
  kind: CompareKind;
  /** "Par direto" (duas obras ou mais têm), "Só em Tauá" ou "Em nenhuma obra". */
  label: string;
}

/** A tabela "Comparar obras" (Tela 4 do modelo): uma linha por atividade padrão ativa, por etapa; uma coluna por obra
 * do cronograma com os serviços ligados; a situação diz quantas obras têm a atividade. */
export function compareWorks(
  activities: readonly StandardActivity[],
  works: readonly ScheduleWork[],
): { columns: ScheduleWork[]; groups: { stage: string; rows: CompareRow[] }[] } {
  const columns = works.filter(w => w.inSchedule).sort(byWorkCode);
  const groups = activitiesByStage(activities, { activeOnly: true }).map(g => ({
    stage: g.stage,
    rows: g.activities.map(activity => {
      const cells = columns.map(w => ({
        workId: w.workId,
        excluded: w.excluded.includes(activity.id),
        services: mappedServices(w, activity.id),
      }));
      const having = columns.filter((_, i) => cells[i].services.length);
      const kind: CompareKind = having.length >= 2 ? 'par' : having.length === 1 ? 'uma' : 'nenhuma';
      const label = kind === 'par' ? 'Par direto' : kind === 'uma' ? `Só em ${having[0].name}` : 'Em nenhuma obra';
      return { activity, cells, kind, label };
    }),
  }));
  return { columns, groups };
}

export function compareCounts(groups: readonly { rows: readonly CompareRow[] }[]): Record<'todas' | CompareKind, number> {
  const rows = groups.flatMap(g => g.rows);
  return {
    todas: rows.length,
    par: rows.filter(r => r.kind === 'par').length,
    uma: rows.filter(r => r.kind === 'uma').length,
    nenhuma: rows.filter(r => r.kind === 'nenhuma').length,
  };
}
