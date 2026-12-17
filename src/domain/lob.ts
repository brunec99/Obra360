/** Linha de Balanço no estilo Prevision (04/11/2026, modelo aprovado): o cronograma de longo prazo
 * como uma atividade por serviço × local, com dependências, linhas de base e medições com fotos.
 * Difere do Planejador (`long-term-plan.ts`), em que cada serviço é uma fórmula (início + ritmo ×
 * pavimento): aqui cada bloco tem data própria, pode atrasar sozinho e é medido sozinho.
 *
 * Tudo em dias úteis do calendário da obra (`LobData.calendar`, de `lob-calendar.ts`: dias da semana
 * trabalhados e dias sem trabalho; sem calendário gravado, segunda a sexta sem feriados), em datas
 * AAAA-MM-DD tratadas em UTC para não escorregar de fuso. As funções de dias úteis recebem o
 * calendário como último parâmetro, opcional: TODO chamador real passa o da obra, senão tela e
 * servidor discordam das datas. Os dados vivem fora do snapshot do planejamento (migração 0038),
 * como a Terminalidade: a ausência das tabelas derruba só estas visões da aba 1. */
import { NON_FULFILLMENT_CAUSES } from './entities';
import {
  addDays,
  daysBetween,
  isLocalDate,
  toMs,
  type LocalDate,
  type LongTermPlanDocument,
  floorSchedule,
  floorLabel,
} from './long-term-plan';
import { SERIES_COLORS } from '../shared/palette';
import { isWorkingDay, type LobCalendar } from './lob-calendar';

export type { LocalDate, LobCalendar };
export type LobId = string;
type Stamped = { id: LobId; createdAt: string; updatedAt: string };

// ─── Entidades ──────────────────────────────────────────────────────────────────

/** Local da obra na Linha de Balanço ("Térreo", "5º pavimento", "Cobertura"); `orderIndex` dá a
 * ordem de baixo para cima. É um cadastro próprio: o dos vagões (`Location`) não tem ordem. */
export interface LobLocal extends Stamped {
  workId: LobId;
  name: string;
  orderIndex: number;
}
/** Serviço (o "pacote de trabalho" do Prevision) da obra: nome, cor, equipe e unidade. Nasce no
 * lançamento de um fluxo ou à mão; a cor é a identidade dos blocos no gráfico. */
export interface LobService extends Stamped {
  workId: LobId;
  name: string;
  color: string;
  team?: string;
  unit?: string;
  orderIndex: number;
  /** Serviço de MARCO (16/12/2026, pedido da Giovanna, regra 17 do modelo): os blocos dele têm duração zero e
   * aparecem como losango (num local) ou linha vertical tracejada (na obra inteira). Ausente = serviço comum. */
  milestone?: boolean;
}
/** Um bloco: o serviço num local, com início (dia útil) e duração em dias úteis.
 *
 * Marco (16/12/2026): `durationDays` 0, num local ou na OBRA INTEIRA (`localId` nulo, só para marco). O marco
 * ocupa um dia só: término = início, e a sucessora "término → início" começa no dia útil seguinte (regra 18). */
export interface LobActivity extends Stamped {
  workId: LobId;
  serviceId: LobId;
  /** Nulo só no marco da obra inteira (migração 0079). */
  localId: LobId | null;
  start: LocalDate;
  durationDays: number;
  /** Prazo do marco (regra 19): término depois dele deixa o marco vermelho e o põe no aviso de atrasados. */
  deadline?: LocalDate;
  /** Datas reais (regra 22): preenchidas pela medição, corrigíveis à mão. */
  actualStart?: LocalDate;
  actualFinish?: LocalDate;
  notes?: string;
  /** Lançamento que criou o bloco, quando veio de um fluxo. */
  launchId?: LobId;
}
/** Dependência com espera em dias úteis (negativa = antecipação). `crew` é a ligação "equipe segue": o mesmo
 * serviço no local seguinte, criada pelo ritmo do lançamento; `fs` é a ligação comum. */
export type LobDependencyKind = 'fs' | 'crew';
/** Tipo da ligação (16/12/2026, pedido da Giovanna, regras 21 a 24 do modelo), como no Project: TI = término →
 * início (o de sempre), II = início → início, TT = término → término, IT = início → término. A espera conta em dias
 * úteis do calendário da obra. As ligações gravadas antes da migração 0079 são TI, e a "equipe segue" é sempre TI. */
export type LobLinkType = 'TI' | 'II' | 'TT' | 'IT';
export interface LobDependency {
  id: LobId;
  workId: LobId;
  predecessorId: LobId;
  successorId: LobId;
  lagDays: number;
  kind: LobDependencyKind;
  /** Ausente = TI (leia sempre por `linkTypeOf`). */
  type?: LobLinkType;
  createdAt: string;
}
export interface LobBaselineEntry {
  activityId: LobId;
  serviceId: LobId;
  /** Nulo no marco da obra inteira. */
  localId: LobId | null;
  start: LocalDate;
  durationDays: number;
  /** Último dia trabalhado na hora da foto (23/11/2026). Gravado porque o calendário da obra pode
   * mudar depois: sem ele, o término da linha de base seria recalculado com o calendário novo e a
   * comparação esconderia o efeito da mudança. Linhas de base antigas não têm; leia sempre por
   * `baselineEntryFinish`. */
  finish?: LocalDate;
}
/** Foto das datas de todos os blocos. `automatic` = gravada pelo sistema antes de um lançamento. */
export interface LobBaseline {
  id: LobId;
  workId: LobId;
  name: string;
  automatic: boolean;
  /** Referência dos indicadores (16/12/2026, regra 9 do modelo da Giovanna, migração 0080): uma por obra, travada
   * com cadeado. IDP, Curva S, dashboards, PDF, Claudia e o resumo de sábado comparam com ela. Ausente = não é. */
  reference?: boolean;
  createdBy: LobId;
  createdAt: string;
  snapshot: LobBaselineEntry[];
}
export type LobRhythm = { kind: 'continuous' } | { kind: 'takt'; days: number } | { kind: 'together' };
export type LobDirection = 'bottom_up' | 'top_down';
/** "Depois de um serviço da obra" (16/12/2026, pedido da Giovanna): em cada local, o serviço inicial do fluxo começa
 * depois do bloco do serviço `serviceId` (um serviço que já está na obra e não faz parte do fluxo) no local
 * `localOffset` posições abaixo (negativo) ou acima (positivo) na ordem dos locais da obra, com `lagDays` dias úteis
 * de espera (negativa = antecipação). Gravado como ligação do tipo `type` (TI por padrão), como as regras de "Editar o pacote". */
export interface LobLaunchAfter {
  serviceId: LobId;
  localOffset: number;
  lagDays: number;
  /** Tipo da ligação (16/12/2026, regra 14 do modelo); ausente = TI. */
  type?: LobLinkType;
}
export interface LobLaunchParams {
  localIds: LobId[];
  /** Data de início. Com `after` é o "Não antes de", opcional: o fluxo nunca começa antes dela. Lançamentos de antes
   * de 16/12/2026 sempre têm a data e nunca têm `after`. */
  start?: LocalDate;
  after?: LobLaunchAfter;
  direction: LobDirection;
  rhythm: LobRhythm;
  /** Revisão do fluxo no lançamento ou na última atualização pela tela (03/12/2026): fluxo com revisão maior
   * mudou depois, e a Linha de Balanço pergunta se atualiza (`lob-flow-sync.ts`). */
  flowRevision?: number;
  /** Os serviços do fluxo como estavam então: a atualização leva só o que mudou no fluxo desde essa foto. */
  flowServices?: FlowService[];
}
/** Registro de um lançamento de fluxo na obra (de onde vieram os blocos e com que parâmetros). */
export interface LobLaunch {
  id: LobId;
  workId: LobId;
  flowId?: LobId;
  flowName: string;
  params: LobLaunchParams;
  activityCount: number;
  launchedBy: LobId;
  launchedAt: string;
}
export type LobMeasurementStatus = 'open' | 'closed';
/** Rodada de medição: numerada, com data; `open` é o rascunho em preenchimento (só um por obra). */
export interface LobMeasurement extends Stamped {
  workId: LobId;
  number: number;
  date: LocalDate;
  status: LobMeasurementStatus;
  note?: string;
  createdBy: LobId;
  closedAt?: string;
  closedBy?: LobId;
}
/** O acumulado realizado (%) de um bloco numa rodada. `previousValue` é o que valia antes da
 * rodada, para saber se houve avanço (e exigir foto). */
export interface LobMeasurementItem extends Stamped {
  measurementId: LobId;
  workId: LobId;
  activityId: LobId;
  value: number;
  previousValue: number;
  note?: string;
  delayCause?: string;
  createdBy: LobId;
}
/** Item de custo apropriado (11/11/2026, IDP ponderado por custo): uma linha do orçamento da obra
 * ligada a um pacote de serviço. O custo do pacote é a soma dos itens dele; item sem pacote fica
 * "não apropriado": é o custo indireto, que desde 15/12/2026 entra no peso em partes iguais entre os
 * pacotes com blocos (`lobWeights`). Um item repartido entre pacotes é uma linha por pacote, com o mesmo
 * código. Um pacote com um item só é o caso de quem digita o custo
 * direto na linha do pacote. Valores em reais, com duas casas. */
export interface LobCostItem extends Stamped {
  workId: LobId;
  serviceId?: LobId;
  /** Código do item no orçamento, quando houver. */
  code?: string;
  description: string;
  amount: number;
  orderIndex: number;
  createdBy: LobId;
}
export interface LobPhoto {
  id: LobId;
  itemId: LobId;
  measurementId: LobId;
  workId: LobId;
  activityId: LobId;
  storagePath: string;
  thumbPath: string;
  width?: number;
  height?: number;
  bytes?: number;
  createdBy: LobId;
  createdAt: string;
  /** URLs assinadas, preenchidas só na resposta do GET. */
  url?: string;
  thumbUrl?: string;
}
export interface LobData {
  locals: LobLocal[];
  services: LobService[];
  activities: LobActivity[];
  dependencies: LobDependency[];
  baselines: LobBaseline[];
  launches: LobLaunch[];
  measurements: LobMeasurement[];
  items: LobMeasurementItem[];
  photos: LobPhoto[];
  /** Itens de custo apropriados (migração 0044). Vazio antes da migração ou sem custo cadastrado. */
  costs: LobCostItem[];
  /** Calendário de dias úteis da obra (migração 0056). Ausente = segunda a sexta, sem feriados: obra
   * que nunca configurou, ou banco ainda sem a migração. Não é uma tabela de linhas como as demais. */
  calendar?: LobCalendar;
}
export const emptyLobData = (): LobData => ({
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
/** Acesso aos custos na resposta: `full` = valores em reais; `masked` = perfil de consulta, que recebe
 * cada item como porcentagem do total (regra 9 do modelo do IDP: o peso continua o mesmo, o valor em
 * reais nunca sai do servidor); `unavailable` = migração 0044 ainda não aplicada. */
export type LobCostAccess = 'full' | 'masked' | 'unavailable';
/** Resposta de GET /api/lob. `available: false` = migração 0038 ainda não aplicada. */
export type LobResponse = ({ available: true; costAccess?: LobCostAccess } & LobData) | { available: false };

// ─── Fluxos de serviços (o macrofluxo do Prevision) ─────────────────────────────

export interface FlowService {
  id: string;
  name: string;
  color: string;
  durationDays: number;
  team?: string;
  unit?: string;
  /** `type` ausente = TI (16/12/2026: o editor de fluxos escolhe o tipo, regra 22). */
  predecessors: { serviceId: string; lagDays: number; type?: LobLinkType }[];
  /** Atividade do macrofluxo padrão (cronograma de suprimentos, 15/12/2026, regra 4): a obra lançada por este fluxo
   * nasce com o serviço ligado a ela. Ausente = sem ligação. Não muda a Linha de Balanço nem conta como mudança do
   * fluxo para "Atualizar pelo fluxo". */
  standardActivityId?: string;
}
/** Molde da empresa (regra 3): criado uma vez, lançado em qualquer obra. Editado como um todo, com
 * trava de revisão como o plano de longo prazo. */
export interface ServiceFlow {
  id: LobId;
  name: string;
  direction: LobDirection;
  services: FlowService[];
  revision: number;
  createdBy: LobId;
  createdAt: string;
  updatedBy: LobId;
  updatedAt: string;
  /** Nomes das obras em que o fluxo já foi lançado; preenchido pela API. */
  usedIn?: string[];
  /** Os ids dessas obras, na mesma ordem (03/12/2026): o editor diz se o fluxo está lançado na obra aberta. */
  usedInWorkIds?: string[];
}
export type ServiceFlowDocument = Pick<ServiceFlow, 'name' | 'direction' | 'services'>;

export const LOB_COLORS: readonly string[] = SERIES_COLORS;
export const LOB_UNITS = ['%', 'm²', 'm', 'm³', 'apartamento', 'laje', 'unidade'];
export const LOB_LIMITS = {
  locals: 300,
  services: 200,
  activities: 20000,
  name: 120,
  notes: 2000,
  durationDays: 730,
  lagDays: 365,
  taktDays: 365,
  baselines: 100,
  flowServices: 200,
  /** Fotos por bloco em cada medição (regra 21). */
  maxPhotosPerItem: 6,
  maxPhotoBytes: 2 * 1024 * 1024,
  maxThumbBytes: 300 * 1024,
  /** Atividades futuras listadas na medição: até 12 meses depois da data (regra 19). */
  futureMonths: 12,
  /** Previsto até hoje menos medido, em pontos percentuais, a partir do qual o bloco conta como atrasado. */
  lateThreshold: 10,
  /** Itens de custo por obra e por gravação (apropriação de custos, 11/11/2026). */
  costItems: 5000,
  costBatch: 3000,
  costDescription: 200,
  costCode: 40,
  /** Teto de um item de custo, em reais (um trilhão): barra valor colado com lixo. */
  maxCostAmount: 1_000_000_000_000,
  /** "N locais abaixo/acima" das ligações por local ("Editar o pacote" e o lançamento depois de um serviço). */
  localOffset: 3,
} as const;
export const DELAY_CAUSES: readonly string[] = NON_FULFILLMENT_CAUSES.filter(c => c !== 'Causa não informada');
/** "mesmo local", "1 local abaixo", "2 locais acima": o local de uma ligação por posição na ordem dos locais. */
export const localOffsetLabel = (offset: number) =>
  offset === 0
    ? 'mesmo local'
    : `${Math.abs(offset).toLocaleString('pt-BR')} ${Math.abs(offset) === 1 ? 'local' : 'locais'} ${offset < 0 ? 'abaixo' : 'acima'}`;
/** As opções do local da predecessora, na ordem do modelo de "Editar o pacote": mesmo local, abaixo (1 a 3), acima (1 a 3). */
export const LOCAL_OFFSETS: readonly number[] = [
  0,
  ...Array.from({ length: LOB_LIMITS.localOffset }, (_, i) => -(i + 1)),
  ...Array.from({ length: LOB_LIMITS.localOffset }, (_, i) => i + 1),
];

/** Caminhos no bucket `medicoes`: `<obra>/<item>/<foto>.jpg` e a miniatura. */
export const lobPhotoPaths = (workId: string, itemId: string, photoId: string) => ({
  storagePath: `${workId}/${itemId}/${photoId}.jpg`,
  thumbPath: `${workId}/${itemId}/${photoId}-thumb.jpg`,
});

// ─── Dias úteis ─────────────────────────────────────────────────────────────────

export const weekday = (date: LocalDate) => new Date(toMs(date)).getUTCDay();
/** Dia útil no calendário da obra; sem calendário, segunda a sexta. */
export const isWorkday = (date: LocalDate, calendar?: LobCalendar) => isWorkingDay(date, calendar);
/** O próprio dia, se útil; senão o dia útil seguinte. */
export function nextWorkday(date: LocalDate, calendar?: LobCalendar): LocalDate {
  let d = date;
  while (!isWorkingDay(d, calendar)) d = addDays(d, 1);
  return d;
}
export function previousWorkday(date: LocalDate, calendar?: LobCalendar): LocalDate {
  let d = date;
  while (!isWorkingDay(d, calendar)) d = addDays(d, -1);
  return d;
}
/** `n` dias úteis depois de `date` (negativo: antes). Parte de um dia útil; zero devolve o próprio. */
export function addWorkdays(date: LocalDate, n: number, calendar?: LobCalendar): LocalDate {
  let d = nextWorkday(date, calendar);
  const step = n < 0 ? -1 : 1;
  for (let k = 0; k < Math.abs(n);) {
    d = addDays(d, step);
    if (isWorkingDay(d, calendar)) k++;
  }
  return d;
}
/** Dias úteis em [from, to): zero quando `to` não passa de `from`. */
export function workdaysBetween(from: LocalDate, to: LocalDate, calendar?: LobCalendar): number {
  if (to <= from) return 0;
  let n = 0;
  for (let d = from; d < to; d = addDays(d, 1)) if (isWorkingDay(d, calendar)) n++;
  return n;
}
/** Primeiro dia útil livre depois do bloco (fim exclusivo): é onde a sucessora "término → início" encaixa. O marco
 * (duração 0) ocupa o próprio dia, então o fim exclusivo dele é o dia útil seguinte, como o de um bloco de um dia:
 * assim `activityEnd` continua sendo sempre o dia útil depois de `activityFinish`. */
export const activityEnd = (a: Pick<LobActivity, 'start' | 'durationDays'>, calendar?: LobCalendar): LocalDate =>
  addWorkdays(a.start, Math.max(a.durationDays, 1), calendar);
/** Último dia trabalhado, o que se mostra como término; no marco, o próprio dia dele. */
export const activityFinish = (a: Pick<LobActivity, 'start' | 'durationDays'>, calendar?: LobCalendar): LocalDate =>
  addWorkdays(a.start, Math.max(a.durationDays - 1, 0), calendar);
/** Marco (16/12/2026): bloco de duração zero. */
export const isMilestone = (a: Pick<LobActivity, 'durationDays'>) => a.durationDays === 0;
/** Marco da obra inteira: sem local. É o único bloco sem local (a tela o desenha como linha vertical). */
export const isWholeWork = (a: Pick<LobActivity, 'localId'>): a is Pick<LobActivity, 'localId'> & { localId: null } => a.localId === null;
/** O bloco com local: a maior parte das visões (linhas por local, medição por local, pacotes) trabalha só com eles. */
export type LocatedActivity = LobActivity & { localId: LobId };
export const hasLocal = (a: LobActivity): a is LocatedActivity => a.localId !== null;

// ─── Tipos de ligação (16/12/2026, regras 18, 21 a 23 do modelo da Giovanna) ───

export const LOB_LINK_TYPES: readonly LobLinkType[] = ['TI', 'II', 'TT', 'IT'];
export const LOB_LINK_TYPE_LABEL: Record<LobLinkType, string> = {
  TI: 'Término → início',
  II: 'Início → início',
  TT: 'Término → término',
  IT: 'Início → término',
};
export const isLobLinkType = (value: unknown): value is LobLinkType =>
  typeof value === 'string' && (LOB_LINK_TYPES as readonly string[]).includes(value);
/** O tipo da ligação; as gravadas antes da migração 0079 (e as de quem não manda o tipo) são TI. */
export const linkTypeOf = (link: { type?: LobLinkType | null }): LobLinkType => link.type ?? 'TI';
/** Rótulo curto da ligação, como no Project: "TI", "II+4", "TT−2" (espera em dias úteis). */
export function linkLabel(link: { type?: LobLinkType | null; lagDays: number }): string {
  const type = linkTypeOf(link);
  if (!link.lagDays) return type;
  return `${type}${link.lagDays > 0 ? '+' : '−'}${Math.abs(link.lagDays)}`;
}
/** Dias úteis do início ao término do bloco: 0 no marco e no bloco de um dia. */
const tailDays = (durationDays: number) => Math.max(durationDays - 1, 0);
/** Quantos dias úteis depois do INÍCIO da predecessora a ligação deixa a sucessora começar, no mínimo: a mesma conta
 * de `linkMinimumStart`, em forma de deslocamento, para a passagem de volta do caminho crítico. */
export function linkOffset(link: { type?: LobLinkType | null; lagDays: number }, predecessorDays: number, successorDays: number): number {
  const lag = link.lagDays;
  const predEnd = Math.max(predecessorDays, 1);
  switch (linkTypeOf(link)) {
    case 'II':
      return lag;
    case 'IT':
      return lag - tailDays(successorDays);
    case 'TT':
      return predEnd + lag - 1 - tailDays(successorDays);
    default:
      return predEnd + (successorDays > 0 ? lag : lag - 1);
  }
}
/** Menor início que UMA ligação permite à sucessora, em dias úteis do calendário da obra:
 * - TI: a sucessora começa depois do término da predecessora (+ espera); se a sucessora é marco, ele cai no próprio
 *   último dia da predecessora (regra 18), e a sucessora de um marco começa no dia útil seguinte a ele;
 * - II: começa quando a predecessora começa (+ espera);
 * - TT: termina quando a predecessora termina (+ espera);
 * - IT: termina quando a predecessora começa (+ espera).
 * A TI entre blocos comuns é exatamente a conta de antes da migração 0079 (fim exclusivo + espera): as ligações de
 * hoje viram TI sem mudar nenhuma data (regra 21). `predEnd` é o fim exclusivo da predecessora já calculado (o
 * planejador de movimentos guarda essa conta); sem ele, sai de `activityEnd`. */
export function linkMinimumStart(
  link: { type?: LobLinkType | null; lagDays: number },
  pred: Pick<LobActivity, 'start' | 'durationDays'>,
  successorDays: number,
  calendar?: LobCalendar,
  predEnd?: LocalDate,
): LocalDate {
  const lag = link.lagDays;
  switch (linkTypeOf(link)) {
    case 'II':
      return addWorkdays(pred.start, lag, calendar);
    case 'IT':
      return addWorkdays(pred.start, lag - tailDays(successorDays), calendar);
    case 'TT':
      return addWorkdays(predEnd ?? activityEnd(pred, calendar), lag - 1 - tailDays(successorDays), calendar);
    default:
      return addWorkdays(predEnd ?? activityEnd(pred, calendar), successorDays > 0 ? lag : lag - 1, calendar);
  }
}
/** Dias úteis que o término do bloco passou do prazo (regra 19): 0 sem prazo ou dentro dele. Vale a data real,
 * quando há. */
export function deadlineDelay(
  a: Pick<LobActivity, 'start' | 'durationDays' | 'deadline' | 'actualFinish'>,
  calendar?: LobCalendar,
): number {
  if (!a.deadline) return 0;
  const finish = a.actualFinish ?? activityFinish(a, calendar);
  return Math.max(0, workdayDelta(a.deadline, finish, calendar));
}

/** Término (último dia trabalhado) de um bloco numa linha de base: o gravado na foto ou, nas linhas
 * de base antigas, o calculado pelo calendário atual. */
export const baselineEntryFinish = (entry: LobBaselineEntry, calendar?: LobCalendar): LocalDate =>
  entry.finish ?? activityFinish(entry, calendar);
/** Fim exclusivo do bloco na linha de base: o primeiro dia útil depois do término dele. */
export const baselineEntryEnd = (entry: LobBaselineEntry, calendar?: LobCalendar): LocalDate =>
  entry.finish ? nextWorkday(addDays(entry.finish, 1), calendar) : activityEnd(entry, calendar);

// ─── Desvio contra a linha de base ──────────────────────────────────────────────

/** Dias úteis de `from` até `to`, com sinal: positivo quando `to` vem depois (atraso), negativo quando
 * vem antes (adiantamento), zero no mesmo dia. Conta os dias trabalhados DEPOIS de `from` até `to`,
 * inclusive: de sexta para segunda é 1, e uma data que virou dia sem trabalho não conta por ela mesma. */
export function workdayDelta(from: LocalDate, to: LocalDate, calendar?: LobCalendar): number {
  if (to === from) return 0;
  return to > from
    ? workdaysBetween(addDays(from, 1), addDays(to, 1), calendar)
    : -workdaysBetween(addDays(to, 1), addDays(from, 1), calendar);
}
/** O bloco comparado com a linha de base (23/11/2026, retorno de quem vem do Prevision): `new` = não
 * existia na foto; senão, as datas da foto e o desvio de início e de término em DIAS ÚTEIS do
 * calendário da obra (positivo = atrasado em relação à linha de base, negativo = adiantado). O desvio
 * que vale como "o desvio do bloco" é o do término. */
export type LobBaselineDeviation =
  | { status: 'new' }
  | {
      status: 'compared';
      baselineStart: LocalDate;
      /** Último dia trabalhado na linha de base. */
      baselineFinish: LocalDate;
      baselineDurationDays: number;
      startDays: number;
      finishDays: number;
    };
export function baselineDeviation(
  activity: Pick<LobActivity, 'start' | 'durationDays'>,
  entry: LobBaselineEntry | undefined,
  calendar?: LobCalendar,
): LobBaselineDeviation {
  if (!entry) return { status: 'new' };
  const baselineFinish = baselineEntryFinish(entry, calendar);
  return {
    status: 'compared',
    baselineStart: entry.start,
    baselineFinish,
    baselineDurationDays: entry.durationDays,
    startDays: workdayDelta(entry.start, activity.start, calendar),
    finishDays: workdayDelta(baselineFinish, activityFinish(activity, calendar), calendar),
  };
}
/** As entradas de uma linha de base por bloco. */
export const baselineEntries = (baseline: Pick<LobBaseline, 'snapshot'>) => new Map(baseline.snapshot.map(e => [e.activityId, e]));
/** Começo e término da obra numa linha de base (02/12/2026): o menor início e o último dia trabalhado entre os
 * blocos da foto. Linha de base vazia, sem período. */
export function baselineSpan(
  baseline: Pick<LobBaseline, 'snapshot'>,
  calendar?: LobCalendar,
): { start: LocalDate; finish: LocalDate } | undefined {
  if (!baseline.snapshot.length) return undefined;
  let start = baseline.snapshot[0].start,
    finish = baselineEntryFinish(baseline.snapshot[0], calendar);
  for (const entry of baseline.snapshot) {
    if (entry.start < start) start = entry.start;
    const end = baselineEntryFinish(entry, calendar);
    if (end > finish) finish = end;
  }
  return { start, finish };
}
/** Dias de um mês médio do calendário (365,25 ÷ 12). */
const DAYS_PER_MONTH = 30.4375;
/** Duração em meses corridos de `start` a `finish`, contando os dois dias (02/12/2026, cartões "Duração da linha de
 * base" e "Duração do planejamento" da aba 1.1): os dias corridos ÷ 30,4375, o mês médio do ano, com uma casa
 * decimal. Um ano inteiro dá 12,0; de 01/12 a 28/02 dá 3,0. Não usa o calendário de dias úteis: é a conta que a
 * engenharia faz do prazo da obra em meses. */
export function monthsBetween(start: LocalDate, finish: LocalDate): number {
  return Math.round(((daysBetween(start, finish) + 1) / DAYS_PER_MONTH) * 10) / 10;
}
/** "24,5 meses", "1,0 mês", "−0,8 mês": a duração em meses com uma casa decimal, como os cartões mostram. */
export function formatMonths(months: number, signed = false): string {
  const abs = Math.abs(months);
  const text = abs.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const sign = signed ? (months > 0 ? '+' : months < 0 ? '−' : '') : months < 0 ? '−' : '';
  return `${sign}${text} ${abs >= 2 ? 'meses' : 'mês'}`;
}
/** Término da obra numa linha de base: o último dia trabalhado entre os blocos da foto. */
export function baselineFinishDate(baseline: Pick<LobBaseline, 'snapshot'>, calendar?: LobCalendar): LocalDate | undefined {
  let max: LocalDate | undefined;
  for (const entry of baseline.snapshot) {
    const finish = baselineEntryFinish(entry, calendar);
    if (!max || finish > max) max = finish;
  }
  return max;
}

// ─── Rede e reprogramação ───────────────────────────────────────────────────────

/** Predecessoras de cada bloco. */
export function predecessorsOf(dependencies: LobDependency[]) {
  const map = new Map<LobId, LobDependency[]>();
  for (const d of dependencies) {
    const list = map.get(d.successorId) ?? [];
    list.push(d);
    map.set(d.successorId, list);
  }
  return map;
}
export function successorsOf(dependencies: LobDependency[]) {
  const map = new Map<LobId, LobDependency[]>();
  for (const d of dependencies) {
    const list = map.get(d.predecessorId) ?? [];
    list.push(d);
    map.set(d.predecessorId, list);
  }
  return map;
}
/** Ordem topológica dos blocos (predecessoras antes). Blocos presos num ciclo ficam de fora.
 * O(V + E): cada bloco conhece as suas sucessoras (23/11/2026; antes, a cada bloco liberado a função
 * varria todos os outros, o que pesava ao arrastar numa obra de 600 blocos). A ordem devolvida é a
 * mesma de antes: por ondas, e dentro da onda na ordem em que os blocos vieram. */
export function topologicalActivities(activities: LobActivity[], dependencies: LobDependency[]): LobActivity[] {
  const index = new Map<LobId, number>();
  activities.forEach((a, i) => index.set(a.id, i));
  const pending = new Map<LobId, Set<LobId>>(activities.map(a => [a.id, new Set()]));
  const successors = new Map<LobId, LobId[]>();
  for (const d of dependencies) {
    if (!index.has(d.predecessorId) || !index.has(d.successorId) || d.predecessorId === d.successorId) continue;
    const preds = pending.get(d.successorId)!;
    if (preds.has(d.predecessorId)) continue;
    preds.add(d.predecessorId);
    const list = successors.get(d.predecessorId);
    if (list) list.push(d.successorId);
    else successors.set(d.predecessorId, [d.successorId]);
  }
  // Sucessoras na ordem dos blocos: é a ordem em que a varredura antiga as encontrava.
  for (const list of successors.values()) if (list.length > 1) list.sort((x, y) => index.get(x)! - index.get(y)!);
  const byId = new Map(activities.map(a => [a.id, a]));
  const order: LobActivity[] = [];
  let ready = activities.filter(a => pending.get(a.id)!.size === 0).map(a => a.id);
  while (ready.length) {
    const next: LobId[] = [];
    for (const id of ready) {
      order.push(byId.get(id)!);
      for (const other of successors.get(id) ?? []) {
        const preds = pending.get(other)!;
        if (preds.delete(id) && preds.size === 0) next.push(other);
      }
    }
    ready = next;
  }
  return order;
}
/** Verdadeiro se ligar `predecessorId` → `successorId` fecharia um ciclo (o sucessor já é ancestral). */
export function wouldCycle(dependencies: LobDependency[], predecessorId: LobId, successorId: LobId): boolean {
  if (predecessorId === successorId) return true;
  const preds = predecessorsOf(dependencies);
  const seen = new Set<LobId>();
  const stack = [predecessorId];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === successorId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const d of preds.get(id) ?? []) stack.push(d.predecessorId);
  }
  return false;
}
/** Início mínimo imposto pelas predecessoras, pelo tipo de cada ligação (`linkMinimumStart`); indefinido sem
 * predecessora. `durationDays` troca a duração do próprio bloco na conta (TT e IT dependem dela). */
export function minimumStart(
  activityId: LobId,
  activities: Map<LobId, LobActivity>,
  preds: Map<LobId, LobDependency[]>,
  calendar?: LobCalendar,
  durationDays?: number,
): LocalDate | undefined {
  let best: LocalDate | undefined;
  const days = durationDays ?? activities.get(activityId)?.durationDays ?? 1;
  for (const d of preds.get(activityId) ?? []) {
    const p = activities.get(d.predecessorId);
    if (!p) continue;
    const candidate = linkMinimumStart(d, p, days, calendar);
    if (!best || candidate > best) best = candidate;
  }
  return best;
}
/** Reprograma em cascata: só empurra para frente quem ficou antes do mínimo; folga dada à mão fica.
 * Devolve só os blocos que mudaram. */
export function cascade(activities: LobActivity[], dependencies: LobDependency[], calendar?: LobCalendar): LobActivity[] {
  const next = new Map(activities.map(a => [a.id, { ...a }]));
  const preds = predecessorsOf(dependencies);
  const changed: LobActivity[] = [];
  for (const original of topologicalActivities(activities, dependencies)) {
    const a = next.get(original.id)!;
    const minimum = minimumStart(a.id, next, preds, calendar);
    if (minimum && minimum > a.start) {
      a.start = minimum;
      changed.push(a);
    }
  }
  return changed;
}
/** "Remover folgas" (02/12/2026, pedido do usuário): recalcula o cronograma "o mais cedo possível". Cada bloco
 * ainda não iniciado (sem início real) que tem predecessora passa a começar exatamente no mínimo que elas
 * permitem (término da predecessora + espera, em dias úteis do calendário da obra): a folga dada à mão some e o
 * bloco que estava antes do mínimo vai para ele. Bloco sem predecessora e bloco já iniciado ficam onde estão
 * (são as âncoras da rede). As durações não mudam. Em ordem topológica, então a predecessora que andou já
 * puxa as sucessoras na mesma passada. Devolve só os blocos cujo início mudou. */
export function removeSlack(activities: LobActivity[], dependencies: LobDependency[], calendar?: LobCalendar): LobActivity[] {
  const next = new Map(activities.map(a => [a.id, { ...a }]));
  const preds = predecessorsOf(dependencies);
  const original = new Map(activities.map(a => [a.id, a]));
  const changed: LobActivity[] = [];
  for (const node of topologicalActivities(activities, dependencies)) {
    const a = next.get(node.id)!;
    if (a.actualStart) continue;
    const minimum = minimumStart(a.id, next, preds, calendar);
    if (!minimum || minimum === a.start) continue;
    a.start = minimum;
    if (a.start !== original.get(a.id)!.start) changed.push(a);
  }
  return changed;
}
/** O que "Remover folgas" faria, para a pergunta antes de gravar: quantos blocos antecipam, quantos atrasam
 * (estavam antes do fim das predecessoras) e o término da obra antes e depois. */
export interface RemoveSlackPreview {
  changed: LobActivity[];
  earlier: number;
  later: number;
  finishBefore?: LocalDate;
  finishAfter?: LocalDate;
}
export function removeSlackPreview(activities: LobActivity[], dependencies: LobDependency[], calendar?: LobCalendar): RemoveSlackPreview {
  const changed = removeSlack(activities, dependencies, calendar);
  const before = new Map(activities.map(a => [a.id, a.start]));
  const earlier = changed.filter(a => a.start < before.get(a.id)!).length;
  const updates = new Map(changed.map(a => [a.id, a]));
  return {
    changed,
    earlier,
    later: changed.length - earlier,
    finishBefore: lobSpan(activities, calendar)?.finish,
    finishAfter: lobSpan(
      activities.map(a => updates.get(a.id) ?? a),
      calendar,
    )?.finish,
  };
}
/** Mudança de calendário (regra de 23/11/2026): as durações em dias úteis ficam como estão; o início
 * que cair em dia sem trabalho vai para o próximo dia útil; e a rede é recalculada em cascata, pela
 * mesma regra de sempre (só empurra para a frente quem ficou antes do mínimo; folga dada à mão fica).
 * Devolve só os blocos cujo INÍCIO mudou. O término de um bloco pode mudar sem o início mudar (um
 * feriado no meio dele): quem mostra a prévia compara os términos com `calendarChangePreview`. */
export function applyCalendar(activities: LobActivity[], dependencies: LobDependency[], calendar?: LobCalendar): LobActivity[] {
  const snapped = activities.map(a => {
    const start = nextWorkday(a.start, calendar);
    return start === a.start ? a : { ...a, start };
  });
  const result = new Map<LobId, LobActivity>();
  snapped.forEach((a, i) => {
    if (a !== activities[i]) result.set(a.id, a);
  });
  for (const a of cascade(snapped, dependencies, calendar)) result.set(a.id, a);
  return [...result.values()];
}
export interface CalendarChangePreview {
  /** Blocos cujo início ou término muda de data. */
  changedBlocks: number;
  /** Dos que mudam, os que mudam de início (são os gravados). */
  movedStarts: number;
  /** Término da obra (último dia trabalhado) antes e depois; indefinidos sem blocos. */
  finishBefore?: LocalDate;
  finishAfter?: LocalDate;
}
/** O efeito de trocar o calendário `from` por `to`, para a prévia da tela e o resumo do comando. */
export function calendarChangePreview(
  activities: LobActivity[],
  dependencies: LobDependency[],
  from: LobCalendar | undefined,
  to: LobCalendar | undefined,
): CalendarChangePreview {
  const moved = new Map(applyCalendar(activities, dependencies, to).map(a => [a.id, a]));
  let changedBlocks = 0;
  for (const a of activities) {
    const next = moved.get(a.id) ?? a;
    if (next.start !== a.start || activityFinish(next, to) !== activityFinish(a, from)) changedBlocks++;
  }
  const after = activities.map(a => moved.get(a.id) ?? a);
  return {
    changedBlocks,
    movedStarts: moved.size,
    finishBefore: lobSpan(activities, from)?.finish,
    finishAfter: lobSpan(after, to)?.finish,
  };
}
/** Planejador de movimentos sobre UMA foto da obra (23/11/2026): monta uma vez a rede (predecessoras,
 * ordem topológica, a cascata do estado atual) e responde a vários "e se este bloco começasse em tal
 * dia?" recalculando só o bloco e as suas sucessoras. É o que o arrasto usa no navegador, dia a dia,
 * e o que o servidor usa ao gravar (`moveActivity` é este planejador com um movimento só): a mesma
 * regra dos dois lados, senão a tela mostraria uma data e o servidor gravaria outra. */
export interface LobMovePlanner {
  /** Os blocos alterados ao mover `id` para `start` (e, se informada, trocar a duração): o mesmo
   * resultado de `moveActivity`, na mesma ordem. Não altera a foto: cada chamada parte dela. */
  move(id: LobId, start: LocalDate, durationDays?: number): LobActivity[];
}
export function createMovePlanner(activities: LobActivity[], dependencies: LobDependency[], calendar?: LobCalendar): LobMovePlanner {
  const original = new Map(activities.map(a => [a.id, a]));
  const preds = predecessorsOf(dependencies);
  const succ = successorsOf(dependencies);
  const order = topologicalActivities(activities, dependencies);
  const position = new Map<LobId, number>();
  order.forEach((a, i) => position.set(a.id, i));
  const endOf = (a: Pick<LobActivity, 'start' | 'durationDays'>) => activityEnd(a, calendar);

  /** A cascata da foto sem movimento nenhum: quem já estava antes do mínimo vai para o lugar (é o
   * que `cascade` sempre fez a cada comando). Só o início de quem mudou; o fim de todos, guardado
   * para as contas seguintes não refazerem a soma de dias úteis. */
  const settledStart = new Map<LobId, LocalDate>();
  const settledEnd = new Map<LobId, LocalDate>();
  for (const a of order) {
    let start = a.start;
    for (const d of preds.get(a.id) ?? []) {
      const p = original.get(d.predecessorId);
      if (!p) continue;
      const pStart = settledStart.get(p.id) ?? p.start;
      const candidate = linkMinimumStart(
        d,
        { start: pStart, durationDays: p.durationDays },
        a.durationDays,
        calendar,
        settledEnd.get(p.id) ?? endOf(p),
      );
      if (candidate > start) start = candidate;
    }
    if (start !== a.start) settledStart.set(a.id, start);
    settledEnd.set(a.id, start === a.start ? endOf(a) : endOf({ start, durationDays: a.durationDays }));
  }
  /** Sucessoras (diretas e indiretas) de cada bloco, em ordem topológica; montadas na primeira vez. */
  const followers = new Map<LobId, LobActivity[]>();
  const followersOf = (id: LobId) => {
    let list = followers.get(id);
    if (!list) {
      const seen = new Set<LobId>();
      const stack = [id];
      while (stack.length) {
        const current = stack.pop()!;
        for (const d of succ.get(current) ?? [])
          if (!seen.has(d.successorId)) {
            seen.add(d.successorId);
            stack.push(d.successorId);
          }
      }
      seen.delete(id);
      list = order.filter(a => seen.has(a.id));
      followers.set(id, list);
    }
    return list;
  };

  return {
    move(id, start, durationDays) {
      const source = original.get(id);
      if (!source) return [];
      // O pedido: nunca antes do mínimo das predecessoras (pelas datas da foto) nem em dia sem trabalho.
      const minimum = minimumStart(id, original, preds, calendar, durationDays);
      const wanted = nextWorkday(start, calendar);
      const target: LobActivity = { ...source, start: minimum && minimum > wanted ? minimum : wanted };
      if (durationDays !== undefined) target.durationDays = durationDays;

      // Só o bloco e as sucessoras dele mudam em relação à cascata da foto; o resto já está calculado.
      const movedStart = new Map<LobId, LocalDate>();
      const movedEnd = new Map<LobId, LocalDate>();
      const startOf = (a: LobActivity) => movedStart.get(a.id) ?? settledStart.get(a.id) ?? a.start;
      const endAt = (a: LobActivity) => movedEnd.get(a.id) ?? settledEnd.get(a.id) ?? endOf(a);
      const settle = (a: LobActivity, own: LocalDate, duration: number) => {
        let next = own;
        for (const d of preds.get(a.id) ?? []) {
          const p = original.get(d.predecessorId);
          if (!p) continue;
          // Predecessora presa num ciclo não entra na ordem: vale a data da foto (ou a do pedido).
          const candidate = linkMinimumStart(d, { start: startOf(p), durationDays: p.durationDays }, duration, calendar, endAt(p));
          if (candidate > next) next = candidate;
        }
        movedStart.set(a.id, next);
        movedEnd.set(a.id, endOf({ start: next, durationDays: duration }));
        return next;
      };
      const inOrder = position.has(id);
      let pushedTarget = false;
      if (inOrder) {
        const settled = settle(target, target.start, target.durationDays);
        pushedTarget = settled > target.start;
        target.start = settled;
        for (const a of followersOf(id)) settle(a, a.start, a.durationDays);
      } else {
        movedStart.set(id, target.start);
        movedEnd.set(id, endOf(target));
      }

      // Mesma ordem de sempre: os empurrados pela cascata em ordem topológica e, se o próprio bloco
      // não foi empurrado mas mudou, ele por último.
      const affected = inOrder ? new Set(followersOf(id).map(a => a.id)) : new Set<LobId>();
      const result: LobActivity[] = [];
      for (const a of order) {
        if (a.id === id) {
          if (pushedTarget) result.push(target);
          continue;
        }
        const next = affected.has(a.id) ? startOf(a) : (settledStart.get(a.id) ?? a.start);
        if (next !== a.start) result.push({ ...a, start: next });
      }
      if (!pushedTarget && (target.start !== source.start || target.durationDays !== source.durationDays)) result.push(target);
      return result;
    },
  };
}
/** Move um bloco para `start` (regra 16): nunca antes do mínimo das predecessoras, e as sucessoras
 * são empurradas. Devolve os blocos alterados (o próprio incluído, se mudou). */
export function moveActivity(
  activities: LobActivity[],
  dependencies: LobDependency[],
  id: LobId,
  start: LocalDate,
  durationDays?: number,
  calendar?: LobCalendar,
): LobActivity[] {
  return createMovePlanner(activities, dependencies, calendar).move(id, start, durationDays);
}
/** Blocos que acompanham `id` ao arrastar: todos os sucessores, direta ou indiretamente. */
export function descendants(dependencies: LobDependency[], id: LobId): Set<LobId> {
  const succ = successorsOf(dependencies);
  const seen = new Set<LobId>();
  const stack = [id];
  while (stack.length) {
    const current = stack.pop()!;
    for (const d of succ.get(current) ?? [])
      if (!seen.has(d.successorId)) {
        seen.add(d.successorId);
        stack.push(d.successorId);
      }
  }
  return seen;
}

// ─── Fluxos: validação e lançamento ─────────────────────────────────────────────

export class LobError extends Error {}
const fail = (message: string): never => {
  throw new LobError(message);
};
export const isLobError = (error: unknown): error is LobError => error instanceof LobError;

/** "Térreo", "terreo" e " TÉRREO " são o mesmo nome. */
export const normalizeName = (name: string) => name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Ordem topológica dos serviços do fluxo; ciclo = erro. */
export function flowOrder(services: FlowService[]): FlowService[] {
  const ids = new Set(services.map(s => s.id));
  const pending = new Map(
    services.map(s => [s.id, new Set(s.predecessors.map(p => p.serviceId).filter(id => ids.has(id) && id !== s.id))]),
  );
  const byId = new Map(services.map(s => [s.id, s]));
  const order: FlowService[] = [];
  let ready = services.filter(s => pending.get(s.id)!.size === 0).map(s => s.id);
  while (ready.length) {
    const next: string[] = [];
    for (const id of ready) {
      order.push(byId.get(id)!);
      for (const [other, preds] of pending) if (preds.delete(id) && preds.size === 0) next.push(other);
    }
    ready = next;
  }
  if (order.length !== services.length) fail('O fluxo tem um ciclo de predecessoras: um serviço depende, no fim, dele mesmo.');
  return order;
}
/** Travas do lançamento (regra 7): ao menos dois serviços, um só serviço inicial, sem ciclo. */
export function validateFlowForLaunch(flow: ServiceFlowDocument) {
  if (flow.services.length < 2) fail('Um fluxo precisa de ao menos dois serviços para ser lançado.');
  const initial = flow.services.filter(s => !s.predecessors.length);
  if (initial.length === 0) fail('O fluxo não tem serviço inicial: algum serviço precisa começar sem predecessora.');
  if (initial.length > 1)
    fail(`O fluxo tem ${initial.length} serviços iniciais (${initial.map(s => s.name).join(', ')}). Separe em dois fluxos ou ligue-os.`);
  const self = flow.services.find(s => s.predecessors.some(p => p.serviceId === s.id));
  if (self) fail(`"${self.name}" não pode depender dele mesmo.`);
  flowOrder(flow.services);
}
/** Confere o documento de um fluxo vindo do navegador e devolve a cópia limpa. */
export function validateFlowDocument(input: unknown): ServiceFlowDocument {
  if (!input || typeof input !== 'object') fail('Fluxo inválido.');
  const raw = input as Record<string, unknown>;
  const name = typeof raw.name === 'string' ? raw.name.replace(/\s+/g, ' ').trim() : '';
  if (!name) fail('Informe o nome do fluxo.');
  if (name.length > LOB_LIMITS.name) fail(`O nome do fluxo passa de ${LOB_LIMITS.name} caracteres.`);
  const direction: LobDirection = raw.direction === 'top_down' ? 'top_down' : 'bottom_up';
  if (!Array.isArray(raw.services)) fail('Lista de serviços do fluxo inválida.');
  const rawServices = raw.services as unknown[];
  if (rawServices.length > LOB_LIMITS.flowServices) fail(`Um fluxo aceita no máximo ${LOB_LIMITS.flowServices} serviços.`);
  const ids = new Set<string>();
  const names = new Set<string>();
  const services: FlowService[] = rawServices.map((item, index) => {
    const s = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const id = typeof s.id === 'string' && s.id ? s.id : fail(`Serviço ${index + 1} sem identificador.`);
    if (ids.has(id)) fail('Dois serviços do fluxo têm o mesmo identificador.');
    ids.add(id);
    const sName = typeof s.name === 'string' ? s.name.replace(/\s+/g, ' ').trim() : '';
    if (!sName) fail(`Informe o nome do serviço ${index + 1}.`);
    if (sName.length > LOB_LIMITS.name) fail(`O nome "${sName}" passa de ${LOB_LIMITS.name} caracteres.`);
    if (names.has(normalizeName(sName))) fail(`O serviço "${sName}" aparece duas vezes no fluxo.`);
    names.add(normalizeName(sName));
    const durationDays = Number(s.durationDays);
    if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > LOB_LIMITS.durationDays)
      fail(`Duração de "${sName}" inválida: informe de 1 a ${LOB_LIMITS.durationDays} dias úteis.`);
    const color =
      typeof s.color === 'string' && /^#[0-9a-f]{6}$/i.test(s.color) ? s.color.toLowerCase() : LOB_COLORS[index % LOB_COLORS.length];
    const team = typeof s.team === 'string' && s.team.trim() ? s.team.trim().slice(0, LOB_LIMITS.name) : undefined;
    const unit = typeof s.unit === 'string' && s.unit.trim() ? s.unit.trim().slice(0, 40) : undefined;
    // Cronograma de suprimentos (15/12/2026, regra 4): a atividade padrão do serviço, texto de 1 a 80 caracteres;
    // qualquer outra coisa sai, sem recusar o fluxo.
    const standard = typeof s.standardActivityId === 'string' ? s.standardActivityId.trim() : '';
    const standardActivityId = standard && standard.length <= 80 ? standard : undefined;
    const predecessors = Array.isArray(s.predecessors)
      ? s.predecessors.map(p => {
          const link = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
          const serviceId = typeof link.serviceId === 'string' ? link.serviceId : fail(`Predecessora inválida em "${sName}".`);
          const lagDays = link.lagDays === undefined || link.lagDays === null || link.lagDays === '' ? 0 : Number(link.lagDays);
          if (!Number.isInteger(lagDays) || Math.abs(lagDays) > LOB_LIMITS.lagDays)
            fail(`Espera inválida em "${sName}": use de −${LOB_LIMITS.lagDays} a ${LOB_LIMITS.lagDays} dias.`);
          // Tipo da ligação (16/12/2026): só grava quando não é TI, para os fluxos de antes ficarem iguais (e
          // "Atualizar pelo fluxo" não ver mudança onde não houve).
          if (link.type !== undefined && link.type !== null && !isLobLinkType(link.type)) fail(`Tipo de ligação inválido em "${sName}".`);
          const type = isLobLinkType(link.type) ? link.type : 'TI';
          return type === 'TI' ? { serviceId, lagDays } : { serviceId, lagDays, type };
        })
      : [];
    return { id, name: sName, color, durationDays, team, unit, predecessors, ...(standardActivityId ? { standardActivityId } : {}) };
  });
  for (const s of services) {
    const seen = new Set<string>();
    for (const p of s.predecessors) {
      if (!ids.has(p.serviceId)) fail(`"${s.name}" depende de um serviço que não está no fluxo.`);
      if (p.serviceId === s.id) fail(`"${s.name}" não pode depender dele mesmo.`);
      if (seen.has(p.serviceId)) fail(`"${s.name}" tem a mesma predecessora duas vezes.`);
      seen.add(p.serviceId);
    }
  }
  flowOrder(services);
  return { name, direction, services };
}
/** Nível de precedência de cada serviço do fluxo (coluna da rede): 0 sem predecessora. */
export function flowLevels(services: FlowService[]): Map<string, number> {
  const level = new Map<string, number>();
  for (const s of flowOrder(services)) {
    const preds = s.predecessors.map(p => level.get(p.serviceId)).filter((v): v is number => v !== undefined);
    level.set(s.id, preds.length ? Math.max(...preds) + 1 : 0);
  }
  return level;
}

/** Como o serviço inicial do fluxo começa em cada local (16/12/2026), para a prévia da janela de lançamento. */
export interface LaunchLocalPlan {
  localId: LobId;
  /** Bloco do serviço `after` que o serviço inicial segue neste local; ausente = local sem ele (ou lançamento sem `after`). */
  predecessorId?: LobId;
  /** Início do serviço inicial neste local (do bloco novo ou do que já existia). */
  start: LocalDate;
  /** O que definiu esse início: o fim da predecessora + espera, o ritmo da equipe, a data ("Início" ou "Não antes de")
   * ou o bloco que já existia e foi mantido (regra 11). */
  driver: 'predecessor' | 'rhythm' | 'date' | 'existing';
  /** Último dia trabalhado do fluxo neste local (o maior término entre os blocos dele, novos ou mantidos). */
  finish: LocalDate;
}
export interface LaunchPlan {
  /** Serviços novos da obra (os que já existiam pelo nome são reaproveitados). */
  services: LobService[];
  activities: LobActivity[];
  dependencies: LobDependency[];
  /** Serviço × local que já existia e foi mantido (regra 11). */
  skipped: { serviceName: string; localName: string }[];
  /** Os locais na ordem do lançamento (a do sentido). */
  locals: LaunchLocalPlan[];
  start?: LocalDate;
  end?: LocalDate;
}
export interface LaunchInput {
  workId: LobId;
  flow: ServiceFlowDocument;
  flowId?: LobId;
  locals: LobLocal[];
  params: LobLaunchParams;
  /** A obra como está; `calendar` é o calendário dela (quem passa `data` inteiro já o leva junto). */
  existing: Pick<LobData, 'services' | 'activities' | 'dependencies' | 'calendar'>;
  launchId: LobId;
  now: string;
  newId: () => string;
}
/** "neste local", "1 local abaixo", "2 locais acima": onde o lançamento procurou o bloco predecessor. */
const afterWhere = (offset: number) => (offset === 0 ? 'neste local' : localOffsetLabel(offset));
/** Confere o "depois de um serviço" do lançamento contra a obra e o fluxo e devolve o serviço predecessor. */
function launchAfterService(after: LobLaunchAfter, flow: ServiceFlowDocument, services: LobService[]): LobService {
  if (!Number.isInteger(after.localOffset) || Math.abs(after.localOffset) > LOB_LIMITS.localOffset)
    fail(`Local da predecessora inválido: use até ${LOB_LIMITS.localOffset} locais abaixo ou acima.`);
  if (!Number.isInteger(after.lagDays) || Math.abs(after.lagDays) > LOB_LIMITS.lagDays)
    fail(`Espera inválida: use de −${LOB_LIMITS.lagDays} a ${LOB_LIMITS.lagDays} dias úteis.`);
  const service =
    services.find(s => s.id === after.serviceId) ?? fail('O serviço predecessor não existe mais na obra. Recarregue a página.');
  // Um serviço do próprio fluxo (o mesmo nome, que o lançamento reaproveita) ligaria o fluxo a ele mesmo.
  if (flow.services.some(fs => normalizeName(fs.name) === normalizeName(service.name)))
    fail(`"${service.name}" faz parte deste fluxo: escolha como predecessora um serviço de fora dele.`);
  return service;
}
/** Lança um fluxo (regras 8 a 12): para cada serviço, em ordem topológica, e cada local escolhido,
 * na ordem do sentido, o bloco começa no máximo entre o início pedido, o fim das predecessoras no
 * mesmo local (+ espera) e o ritmo: contínuo (a equipe passa ao local seguinte quando termina) ou
 * takt fixo (início a cada N dias úteis), os dois gravados como dependência "equipe segue". Bloco de
 * serviço que já existe no local é mantido, e as sucessoras encaixam nele. Puro: nada de banco.
 *
 * Com `params.after` (16/12/2026, pedido da Giovanna), o serviço inicial do fluxo também espera, em cada local, o
 * bloco do serviço predecessor no local `localOffset` posições abaixo ou acima na ordem dos locais da obra (a mesma
 * conta de "Editar o pacote"), com a espera informada, e ganha a ligação término → início com ele. A data passa a ser
 * o "Não antes de", opcional. Local sem bloco predecessor segue o ritmo; se nem o ritmo nem a data dizem quando ele
 * começa (o primeiro local, ou qualquer um com "todos juntos"), o lançamento é recusado pedindo a data. */
export function planLaunch(input: LaunchInput): LaunchPlan {
  const { flow, params, existing, workId, now, newId, launchId } = input;
  const calendar = existing.calendar;
  validateFlowForLaunch(flow);
  if (params.start !== undefined && !isLocalDate(params.start))
    fail(params.after ? 'Data "Não antes de" inválida.' : 'Informe a data de início do lançamento.');
  if (!params.after && !params.start) fail('Informe a data de início do lançamento.');
  const chosen = new Set(params.localIds);
  const ordered = input.locals
    .filter(l => chosen.has(l.id))
    .sort((a, b) => a.orderIndex - b.orderIndex || a.name.localeCompare(b.name, 'pt-BR'));
  if (!ordered.length) fail('Marque ao menos um local para lançar o fluxo.');
  if (params.direction === 'top_down') ordered.reverse();
  if (
    params.rhythm.kind === 'takt' &&
    (!Number.isInteger(params.rhythm.days) || params.rhythm.days < 1 || params.rhythm.days > LOB_LIMITS.taktDays)
  )
    fail(`Takt inválido: informe de 1 a ${LOB_LIMITS.taktDays} dias úteis.`);
  const after = params.after;
  const afterService = after && launchAfterService(after, flow, existing.services);

  const floor = params.start ? nextWorkday(params.start, calendar) : undefined;
  const serviceByName = new Map(existing.services.map(s => [normalizeName(s.name), s]));
  const newServices: LobService[] = [];
  let orderIndex = existing.services.reduce((max, s) => Math.max(max, s.orderIndex), -1) + 1;
  const serviceOf = new Map<string, LobService>();
  for (const fs of flowOrder(flow.services)) {
    const found = serviceByName.get(normalizeName(fs.name));
    if (found) {
      serviceOf.set(fs.id, found);
      continue;
    }
    const created: LobService = {
      id: newId(),
      workId,
      name: fs.name,
      color: fs.color,
      team: fs.team,
      unit: fs.unit,
      orderIndex: orderIndex++,
      createdAt: now,
      updatedAt: now,
    };
    newServices.push(created);
    serviceByName.set(normalizeName(fs.name), created);
    serviceOf.set(fs.id, created);
  }
  const existingAt = new Map(existing.activities.map(a => [`${a.serviceId}|${a.localId}`, a]));
  const created = new Map<string, LobActivity>();
  const at = (serviceId: LobId, localId: LobId) => created.get(`${serviceId}|${localId}`) ?? existingAt.get(`${serviceId}|${localId}`);
  // A ordem dos locais da obra, de baixo para cima: é nela que "1 local abaixo" se conta, como nas regras do pacote.
  const workOrder = [...input.locals].sort((a, b) => a.orderIndex - b.orderIndex);
  const position = new Map(workOrder.map((l, i) => [l.id, i]));
  const afterBlock = (localId: LobId) => {
    if (!after || !afterService) return undefined;
    const target = workOrder[(position.get(localId) ?? 0) + after.localOffset];
    // Um marco da obra inteira (16/12/2026) vale para todos os locais: o fluxo pode começar depois do "Fim da estrutura".
    return (target && existingAt.get(`${afterService.id}|${target.id}`)) ?? existingAt.get(`${afterService.id}|null`);
  };
  const activities: LobActivity[] = [];
  const dependencies: LobDependency[] = [];
  const skipped: LaunchPlan['skipped'] = [];
  const localPlans = new Map<LobId, Omit<LaunchLocalPlan, 'finish'>>();
  const dep = (predecessorId: LobId, successorId: LobId, lagDays: number, kind: LobDependencyKind, type: LobLinkType) =>
    dependencies.push({ id: newId(), workId, predecessorId, successorId, lagDays, kind, type, createdAt: now });
  let first: LocalDate | undefined, last: LocalDate | undefined;
  for (const fs of flowOrder(flow.services)) {
    const service = serviceOf.get(fs.id)!;
    const initial = !fs.predecessors.length;
    let previous: LobActivity | undefined;
    for (const local of ordered) {
      const existingBlock = existingAt.get(`${service.id}|${local.id}`);
      if (existingBlock) {
        skipped.push({ serviceName: service.name, localName: local.name });
        if (initial) localPlans.set(local.id, { localId: local.id, start: existingBlock.start, driver: 'existing' });
        previous = existingBlock;
        continue;
      }
      // Cada restrição na ordem data, ritmo, predecessora: no empate, a última vence (é a que "puxou" o bloco).
      let st = floor;
      let driver: LaunchLocalPlan['driver'] = 'date';
      const raise = (candidate: LocalDate, by: LaunchLocalPlan['driver']) => {
        if (!st || candidate >= st) {
          st = candidate;
          driver = by;
        }
      };
      const links: { predecessorId: LobId; lagDays: number; kind: LobDependencyKind; type: LobLinkType }[] = [];
      if (previous && params.rhythm.kind !== 'together') {
        // "Equipe segue": sempre término → início (regra 21).
        const lag = params.rhythm.kind === 'continuous' ? 0 : params.rhythm.days - previous.durationDays;
        raise(linkMinimumStart({ lagDays: lag }, previous, fs.durationDays, calendar), 'rhythm');
        links.push({ predecessorId: previous.id, lagDays: lag, kind: 'crew', type: 'TI' });
      }
      for (const p of fs.predecessors) {
        const predService = serviceOf.get(p.serviceId);
        const predBlock = predService && at(predService.id, local.id);
        if (!predBlock) continue;
        const type = linkTypeOf(p);
        raise(linkMinimumStart({ type, lagDays: p.lagDays }, predBlock, fs.durationDays, calendar), 'predecessor');
        links.push({ predecessorId: predBlock.id, lagDays: p.lagDays, kind: 'fs', type });
      }
      const outside = initial ? afterBlock(local.id) : undefined;
      if (outside && after) {
        // O tipo escolhido na janela (regra 14 do modelo; ausente = TI, como nos lançamentos de antes da 0079).
        const type = linkTypeOf(after);
        raise(linkMinimumStart({ type, lagDays: after.lagDays }, outside, fs.durationDays, calendar), 'predecessor');
        links.push({ predecessorId: outside.id, lagDays: after.lagDays, kind: 'fs', type });
      }
      if (!st)
        return fail(
          `${local.name}: não há bloco de ${afterService?.name ?? 'predecessora'} ${afterWhere(after?.localOffset ?? 0)} para o fluxo começar depois. Informe a data "Não antes de".`,
        );
      const block: LobActivity = {
        id: newId(),
        workId,
        serviceId: service.id,
        localId: local.id,
        start: st,
        durationDays: fs.durationDays,
        launchId,
        createdAt: now,
        updatedAt: now,
      };
      activities.push(block);
      created.set(`${service.id}|${local.id}`, block);
      for (const l of links) dep(l.predecessorId, block.id, l.lagDays, l.kind, l.type);
      if (initial) localPlans.set(local.id, { localId: local.id, start: st, driver, ...(outside ? { predecessorId: outside.id } : {}) });
      previous = block;
      if (!first || st < first) first = st;
      const end = activityEnd(block, calendar);
      if (!last || end > last) last = end;
    }
  }
  if (existing.activities.length + activities.length > LOB_LIMITS.activities) fail(`A obra passaria de ${LOB_LIMITS.activities} blocos.`);
  const locals: LaunchLocalPlan[] = ordered.map(local => {
    let finish: LocalDate | undefined;
    for (const fs of flow.services) {
      const block = at(serviceOf.get(fs.id)!.id, local.id);
      const end = block && activityFinish(block, calendar);
      if (end && (!finish || end > finish)) finish = end;
    }
    const plan = localPlans.get(local.id)!;
    return { ...plan, finish: finish ?? plan.start };
  });
  return { services: newServices, activities, dependencies, skipped, locals, start: first, end: last };
}

// ─── Avanço, previsto e atraso ──────────────────────────────────────────────────

/** Previsto acumulado (%) do bloco até `date`, inclusive: proporção dos dias úteis decorridos. */
export function plannedPercent(a: Pick<LobActivity, 'start' | 'durationDays'>, date: LocalDate, calendar?: LobCalendar): number {
  if (date < a.start) return 0;
  // Marco: cumprido no dia dele (não pesa no avanço: o peso pela duração é zero, regra 20).
  if (a.durationDays <= 0) return 100;
  const end = activityEnd(a, calendar);
  if (date >= end) return 100;
  return Math.round((100 * workdaysBetween(a.start, addDays(date, 1), calendar)) / a.durationDays);
}
export const byRound = (a: LobMeasurement, b: LobMeasurement) => a.date.localeCompare(b.date) || a.number - b.number;
/** Medições fechadas, da mais antiga à mais nova. */
export const closedMeasurements = (measurements: LobMeasurement[]) => measurements.filter(m => m.status === 'closed').sort(byRound);
export const openMeasurement = (measurements: LobMeasurement[]) => measurements.find(m => m.status === 'open');
/** A medição que ainda pode ser editada ou excluída (regra 24): a aberta ou, sem aberta, a última fechada. */
export function editableMeasurement(measurements: LobMeasurement[]): LobMeasurement | undefined {
  const open = openMeasurement(measurements);
  if (open) return open;
  const closed = closedMeasurements(measurements);
  return closed[closed.length - 1];
}
/** Acumulado medido de cada bloco: o valor da medição fechada mais recente (até `until`, inclusive). */
export function measuredPercents(measurements: LobMeasurement[], items: LobMeasurementItem[], until?: LocalDate): Record<LobId, number> {
  const result: Record<LobId, number> = {};
  const byMeasurement = new Map<LobId, LobMeasurementItem[]>();
  for (const item of items) {
    const list = byMeasurement.get(item.measurementId) ?? [];
    list.push(item);
    byMeasurement.set(item.measurementId, list);
  }
  for (const m of closedMeasurements(measurements)) {
    if (until && m.date > until) break;
    for (const item of byMeasurement.get(m.id) ?? []) result[item.activityId] = item.value;
  }
  return result;
}
/** Avanço físico da obra (regra 18): média dos blocos ponderada pela duração de cada um ou, com
 * `weights` (peso por bloco, de `lobWeights` em `lob-performance.ts`), pelo peso informado; bloco
 * fora do mapa pesa zero. */
export function physicalProgress(
  activities: LobActivity[],
  percents: Record<LobId, number>,
  weights?: ReadonlyMap<LobId, number>,
): number | undefined {
  let weight = 0,
    done = 0;
  for (const a of activities) {
    const w = weights ? (weights.get(a.id) ?? 0) : a.durationDays;
    weight += w;
    done += w * (percents[a.id] ?? 0);
  }
  return weight ? done / weight : undefined;
}
export function plannedProgress(
  activities: LobActivity[],
  date: LocalDate,
  weights?: ReadonlyMap<LobId, number>,
  calendar?: LobCalendar,
): number | undefined {
  let weight = 0,
    done = 0;
  for (const a of activities) {
    const w = weights ? (weights.get(a.id) ?? 0) : a.durationDays;
    weight += w;
    done += w * plannedPercent(a, date, calendar);
  }
  return weight ? done / weight : undefined;
}
/** Bloco atrasado (regra 14): previsto até hoje acima do medido, com folga de `lateThreshold` pontos
 * para a semana entre medições não marcar tudo em vermelho. Marco (16/12/2026): atrasado se o dia dele passou sem
 * ser cumprido, ou se a data dele passou do prazo (regra 19). */
export const isLate = (a: LobActivity, measured: number | undefined, today: LocalDate, calendar?: LobCalendar) => {
  if (deadlineDelay(a, calendar) > 0 && (measured ?? 0) < 100) return true;
  if (isMilestone(a)) return (measured ?? 0) < 100 && today > a.start;
  return plannedPercent(a, today, calendar) - (measured ?? 0) >= LOB_LIMITS.lateThreshold && (measured ?? 0) < 100;
};
/** Atraso em dias úteis: quanto do bloco falta em relação ao previsto, em dias. No marco, os dias úteis desde o dia
 * dele sem ser cumprido; com prazo estourado, ao menos os dias além do prazo. */
export const delayDays = (a: LobActivity, measured: number | undefined, today: LocalDate, calendar?: LobCalendar) => {
  if ((measured ?? 0) >= 100) return 0;
  const overdue = deadlineDelay(a, calendar);
  if (isMilestone(a)) return Math.max(overdue, today > a.start ? workdayDelta(a.start, today, calendar) : 0);
  return Math.max(overdue, Math.round(((plannedPercent(a, today, calendar) - (measured ?? 0)) / 100) * a.durationDays));
};
/** Começo e fim do cronograma. */
export function lobSpan(activities: LobActivity[], calendar?: LobCalendar) {
  if (!activities.length) return undefined;
  let start = activities[0].start,
    end = activityEnd(activities[0], calendar);
  for (const a of activities) {
    if (a.start < start) start = a.start;
    const e = activityEnd(a, calendar);
    if (e > end) end = e;
  }
  return { start, end, finish: previousWorkday(addDays(end, -1), calendar), days: daysBetween(start, end) };
}

// ─── Medições ───────────────────────────────────────────────────────────────────

/** Blocos medíveis numa data (regra 19): `current` = começaram até a data e não chegaram a 100%;
 * `future` = começam depois, até 12 meses; `done` = já em 100%. */
/** A mesma data `months` meses depois; no dia 31 de um mês curto, vai ao último dia dele. */
export function addMonths(date: LocalDate, months: number): LocalDate {
  const [y, m, d] = date.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}
export function measurableActivities(activities: LobActivity[], percents: Record<LobId, number>, date: LocalDate) {
  const limit = addMonths(date, LOB_LIMITS.futureMonths);
  const current: LobActivity[] = [],
    future: LobActivity[] = [],
    done: LobActivity[] = [];
  for (const a of activities) {
    const measured = percents[a.id] ?? 0;
    if (measured >= 100) done.push(a);
    else if (a.start <= date) current.push(a);
    else if (a.start <= limit) future.push(a);
  }
  return { current, future, done };
}
export function validateMeasurementValue(value: unknown, previous: number): number {
  // `Number('')` é 0: sem esta conferência, um campo em branco gravaria 0%.
  if (value === null || value === undefined || (typeof value === 'string' && !value.trim())) fail('Informe o realizado acumulado.');
  const n = typeof value === 'string' ? Number(value.replace(',', '.')) : Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 100) fail('O realizado acumulado vai de 0 a 100%.');
  const rounded = Math.round(n * 10) / 10;
  if (rounded < previous) fail(`O acumulado não pode ficar abaixo da medição anterior (${previous}%).`);
  return rounded;
}

// ─── Importar do Planejador (regra 2) ───────────────────────────────────────────

export interface PlannerImport {
  locals: LobLocal[];
  services: LobService[];
  activities: LobActivity[];
  dependencies: LobDependency[];
}
/** Converte o plano do Planejador em blocos: cada pavimento vira um local (de baixo para cima),
 * cada serviço um serviço da obra e cada serviço × pavimento um bloco com a data atual e a duração
 * em dias úteis. As predecessoras do plano viram dependências por pavimento em comum, e o ritmo vira
 * "equipe segue" entre pavimentos consecutivos. Só vale para obra ainda sem blocos. */
/** Devolve o nome livre: "Garagem", "Garagem (2)", "Garagem (3)"… O Planejador aceita nomes
 * repetidos, mas a Linha de Balanço tem nome único por obra (migração 0038). */
function uniqueName(name: string, used: Set<string>) {
  let candidate = name;
  for (let n = 2; used.has(normalizeName(candidate)); n++) candidate = `${name} (${n})`;
  used.add(normalizeName(candidate));
  return candidate;
}
export function fromLongTermPlan(
  document: LongTermPlanDocument,
  workId: LobId,
  now: string,
  newId: () => string,
  calendar?: LobCalendar,
): PlannerImport {
  const usedLocals = new Set<string>();
  const usedServices = new Set<string>();
  const locals: LobLocal[] = [];
  const localByFloor = new Map<number, LobLocal>();
  for (let floor = 1; floor <= document.floorCount; floor++) {
    const local: LobLocal = {
      id: newId(),
      workId,
      name: uniqueName(floorLabel(document, floor), usedLocals),
      orderIndex: floor - 1,
      createdAt: now,
      updatedAt: now,
    };
    locals.push(local);
    localByFloor.set(floor, local);
  }
  const services: LobService[] = [];
  const activities: LobActivity[] = [];
  const dependencies: LobDependency[] = [];
  const blockAt = new Map<string, LobActivity>();
  const serviceByPlan = new Map<string, LobService>();
  document.activities.forEach((planned, index) => {
    const service: LobService = {
      id: newId(),
      workId,
      name: uniqueName(planned.name, usedServices),
      color: planned.color,
      team: planned.teams[0]?.name,
      unit: planned.unit,
      orderIndex: index,
      createdAt: now,
      updatedAt: now,
    };
    services.push(service);
    serviceByPlan.set(planned.id, service);
    let previous: LobActivity | undefined;
    for (const slot of floorSchedule(planned)) {
      const local = localByFloor.get(slot.floor);
      if (!local) continue;
      const start = nextWorkday(slot.start, calendar);
      const durationDays = Math.max(1, workdaysBetween(start, slot.end, calendar));
      const block: LobActivity = {
        id: newId(),
        workId,
        serviceId: service.id,
        localId: local.id,
        start,
        durationDays,
        createdAt: now,
        updatedAt: now,
      };
      activities.push(block);
      blockAt.set(`${planned.id}|${slot.floor}`, block);
      if (previous) {
        const previousEnd = activityEnd(previous, calendar);
        const lag = workdaysBetween(previousEnd, start, calendar) - workdaysBetween(start, previousEnd, calendar);
        dependencies.push({
          id: newId(),
          workId,
          predecessorId: previous.id,
          successorId: block.id,
          lagDays: lag,
          kind: 'crew',
          createdAt: now,
        });
      }
      previous = block;
    }
  });
  for (const planned of document.activities) {
    for (const link of planned.predecessors) {
      const pred = document.activities.find(a => a.id === link.activityId);
      if (!pred) continue;
      for (let floor = Math.max(pred.firstFloor, planned.firstFloor); floor <= Math.min(pred.lastFloor, planned.lastFloor); floor++) {
        const from = blockAt.get(`${pred.id}|${floor}`),
          to = blockAt.get(`${planned.id}|${floor}`);
        if (!from || !to) continue;
        const end = activityEnd(from, calendar);
        // Folga real entre os dois blocos, em dias úteis (negativa quando se sobrepõem).
        const gap = to.start >= end ? workdaysBetween(end, to.start, calendar) : -workdaysBetween(to.start, end, calendar);
        dependencies.push({
          id: newId(),
          workId,
          predecessorId: from.id,
          successorId: to.id,
          // A espera do Planejador é em dias corridos: vira dias úteis pela semana do calendário.
          lagDays: Math.min(Math.round((link.lagDays * (calendar?.weekdays.length ?? 5)) / 7), gap),
          kind: 'fs',
          createdAt: now,
        });
      }
    }
  }
  return { locals, services, activities, dependencies };
}

// ─── Comandos de POST /api/lob/commands ─────────────────────────────────────────

export type LobCommand =
  | { type: 'create_locals'; workId: LobId; names: string[] }
  | { type: 'rename_local'; localId: LobId; name: string }
  | { type: 'reorder_locals'; workId: LobId; localIds: LobId[] }
  | { type: 'delete_local'; localId: LobId }
  | { type: 'create_service'; workId: LobId; name: string; color?: string; team?: string; unit?: string; milestone?: boolean }
  | { type: 'update_service'; serviceId: LobId; name?: string; color?: string; team?: string | null; unit?: string | null }
  | { type: 'delete_service'; serviceId: LobId }
  /** Bloco novo; marco (16/12/2026) = serviço de marco, `durationDays` 0 e `localId` nulo para a obra inteira. */
  | {
      type: 'create_activity';
      workId: LobId;
      serviceId: LobId;
      localId: LobId | null;
      start: LocalDate;
      durationDays: number;
      deadline?: LocalDate;
    }
  | {
      type: 'update_activity';
      activityId: LobId;
      start?: LocalDate;
      durationDays?: number;
      notes?: string | null;
      actualStart?: LocalDate | null;
      actualFinish?: LocalDate | null;
      /** Prazo do marco (regra 19); nulo apaga. */
      deadline?: LocalDate | null;
    }
  | { type: 'delete_activity'; activityId: LobId }
  /** Exclui vários blocos de uma vez (02/12/2026, pedido do usuário), com as ligações deles, numa gravação só.
   * Recusado inteiro se algum já foi medido (como o `delete_activity`). */
  | { type: 'delete_activities'; workId: LobId; activityIds: LobId[] }
  /** "Remover folgas" (02/12/2026): leva cada bloco não iniciado com predecessora para o mínimo que elas
   * permitem (`removeSlack`), com a linha de base automática "Antes de remover folgas <data>" antes. */
  | { type: 'remove_slack'; workId: LobId }
  | {
      type: 'add_dependency';
      workId: LobId;
      predecessorId: LobId;
      successorId: LobId;
      lagDays: number;
      kind?: LobDependencyKind;
      /** Ausente = TI. */
      linkType?: LobLinkType;
    }
  /** Muda a espera e/ou o tipo da ligação (16/12/2026); o que não vier fica como está. */
  | { type: 'update_dependency'; dependencyId: LobId; lagDays?: number; linkType?: LobLinkType }
  | { type: 'remove_dependency'; dependencyId: LobId }
  /** Lança um fluxo da empresa; a rota carrega o fluxo e passa ao planejador. */
  | { type: 'launch_flow'; workId: LobId; flowId: LobId; params: LobLaunchParams }
  /** Atualiza a obra pelo fluxo que mudou depois de lançado (03/12/2026), em todos os lançamentos dele;
   * ver `planFlowSync` em `lob-flow-sync.ts`. `removeDropped` exclui os blocos dos serviços que saíram do
   * fluxo (só os não iniciados e não medidos). */
  | { type: 'sync_flow'; workId: LobId; flowId: LobId; removeDropped: boolean }
  | { type: 'import_planner'; workId: LobId }
  | { type: 'create_baseline'; workId: LobId; name: string }
  | { type: 'restore_baseline'; baselineId: LobId }
  | { type: 'delete_baseline'; baselineId: LobId }
  /** Troca a linha de base de referência dos indicadores (regra 9). */
  | { type: 'set_reference_baseline'; baselineId: LobId }
  /** Adota um cenário como oficial (regras 6 e 7); a rota carrega o cenário (`LobExtras.scenario`) e preenche `name`
   * com o nome dele, para o Histórico. */
  | { type: 'adopt_scenario'; workId: LobId; scenarioId: LobId; name?: string }
  | { type: 'open_measurement'; workId: LobId; measurementId: LobId; date: LocalDate }
  | { type: 'update_measurement'; measurementId: LobId; date?: LocalDate; note?: string | null }
  /** Lança ou corrige valores da medição editável; `itemId` vem do navegador para a foto subir em seguida. */
  | {
      type: 'save_items';
      measurementId: LobId;
      items: { itemId: LobId; activityId: LobId; value: number | string; note?: string | null; delayCause?: string | null }[];
    }
  | { type: 'remove_item'; itemId: LobId }
  | { type: 'close_measurement'; measurementId: LobId }
  | { type: 'delete_measurement'; measurementId: LobId }
  | {
      type: 'add_photo';
      itemId: LobId;
      photoId: LobId;
      storagePath: string;
      thumbPath: string;
      width?: number;
      height?: number;
      bytes?: number;
    }
  | { type: 'delete_photo'; photoId: LobId }
  /** Apropriação de custos (11/11/2026): grava de uma vez os itens novos ou alterados e remove os
   * excluídos. O `id` do item novo vem do navegador (UUID), como o `itemId` da medição. */
  | { type: 'save_costs'; workId: LobId; upsert: LobCostInput[]; remove: LobId[] }
  /** Calendário de dias úteis da obra (23/11/2026): grava o calendário e, na mesma operação, leva os
   * inícios que caírem em dia sem trabalho ao próximo dia útil e recalcula a rede em cascata. Com
   * blocos que mudam de data, guarda antes a linha de base automática "Antes da mudança de calendário". */
  | { type: 'set_calendar'; workId: LobId; calendar: LobCalendar }
  /** Devolve início e duração de vários blocos de uma vez e recalcula a rede (23/11/2026): é o
   * "Desfazer" de um arrasto, que mexe no bloco e em todas as sucessoras, numa gravação só. */
  | { type: 'set_activity_dates'; workId: LobId; items: { activityId: LobId; start: LocalDate; durationDays: number }[] }
  /** Move o pacote inteiro (25/11/2026, pedido do Jorge Lucas): todos os blocos não iniciados do serviço
   * andam `deltaDays` dias úteis (negativo = para trás); ver `planPackageMove` em `lob-package.ts`. */
  | { type: 'move_service'; workId: LobId; serviceId: LobId; deltaDays: number }
  /** "Editar o pacote" (25/11/2026): duração, ritmo e predecessoras iguais em todos os locais marcados,
   * numa gravação só e com a linha de base automática antes; ver `planPackageEdit`. */
  | ({ type: 'edit_service'; workId: LobId } & LobPackageEdit)
  /** O "Desfazer" de "Editar o pacote" até 16/12/2026: devolve as datas e as ligações de antes numa gravação só.
   * Substituído por `revert_changes`; fica aceito para uma aba aberta com a versão anterior da tela. */
  | {
      type: 'revert_service_edit';
      workId: LobId;
      items: { activityId: LobId; start: LocalDate; durationDays: number }[];
      links: LobLinkRevert;
    }
  /** Desfazer e refazer de tudo (16/12/2026, pedido da Giovanna): a tela calcula a diferença entre a obra antes e
   * depois de um comando (`diffLob` em `lob-undo.ts`) e manda o lado que volta (desfazer) ou que repete (refazer).
   * O servidor confere tudo contra a obra de agora (ver `planRevertChanges`) e grava numa operação só. */
  | ({ type: 'revert_changes'; workId: LobId; direction: 'undo' | 'redo'; label: string } & LobChangeSet);
/** As linhas de uma tabela da Linha de Balanço que um desfazer/refazer cria (`insert`, com o id de antes), devolve ao
 * estado de antes (`update`, a linha inteira) e exclui (`remove`). Linhas inteiras de propósito: o que a etapa
 * seguinte acrescentar aos blocos e às ligações volta junto, sem um comando novo. */
export interface LobRowChanges<T> {
  insert: T[];
  update: T[];
  remove: LobId[];
}
/** Um lado da diferença entre dois estados da obra: blocos, ligações, serviços, lançamentos e, quando mudou, o
 * calendário a gravar. Locais, linhas de base, medições e custos ficam de fora: os comandos que mexem neles limpam
 * a pilha de desfazer. */
export interface LobChangeSet {
  activities: LobRowChanges<LobActivity>;
  dependencies: LobRowChanges<LobDependency>;
  services: LobRowChanges<LobService>;
  launches: LobRowChanges<LobLaunch>;
  calendar?: LobCalendar;
}
export const emptyLobChangeSet = (): LobChangeSet => ({
  activities: { insert: [], update: [], remove: [] },
  dependencies: { insert: [], update: [], remove: [] },
  services: { insert: [], update: [], remove: [] },
  launches: { insert: [], update: [], remove: [] },
});
/** Uma regra de predecessora do pacote: o bloco do pacote `serviceId` no local `localOffset` posições
 * abaixo (negativo) ou acima (positivo) na ordem dos locais da obra, com `lagDays` dias úteis de espera. */
export interface LobPackageRule {
  serviceId: LobId;
  localOffset: number;
  lagDays: number;
  /** Tipo da ligação (16/12/2026); ausente = TI. */
  type?: LobLinkType;
}
/** O que a janela "Editar o pacote" manda. `durationDays` ausente mantém a duração de cada bloco;
 * `rhythm: 'chain'` encadeia os locais (ordem de hoje, pela data de início) com `lagDays` de espera;
 * `mode: 'replace'` troca as ligações que já vinham dos pacotes das regras. */
export interface LobPackageEdit {
  serviceId: LobId;
  localIds: LobId[];
  durationDays?: number;
  rhythm: 'chain' | 'keep';
  lagDays: number;
  rules: LobPackageRule[];
  mode: 'replace' | 'add';
}
/** As ligações a devolver no "Desfazer" de "Editar o pacote": as criadas saem, as retiradas voltam
 * (com o mesmo id) e as que mudaram de espera voltam à espera de antes. */
export interface LobLinkRevert {
  remove: LobId[];
  /** `createdAt` volta o original: o script das ligações do Prevision separa as da importação pela data. */
  restore: {
    id: LobId;
    predecessorId: LobId;
    successorId: LobId;
    lagDays: number;
    kind: LobDependencyKind;
    type?: LobLinkType;
    createdAt?: string;
  }[];
  update: { dependencyId: LobId; lagDays: number; type?: LobLinkType }[];
}
/** Um item de custo como a tela manda: `serviceId` nulo = não apropriado; `amount` em reais. */
export interface LobCostInput {
  id: LobId;
  serviceId: LobId | null;
  code?: string | null;
  description: string;
  amount: number;
}
