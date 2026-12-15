import { addDays, type LocalDate } from './long-term-plan';
import type { LobCalendar } from './lob-calendar';
import { activityFinish, addWorkdays } from './lob';

/** Cronograma de suprimentos (15/12/2026, modelo aprovado "Cronograma de suprimentos", decisões D1 a D9 como
 * recomendadas; migração 0078). Substitui a central de compras de 09/12 (V1.24.1). Este arquivo é o contrato:
 * tipos, limites, as regras numeradas do modelo e a conta, sem banco nem tela.
 *
 * Regras do modelo (o número entre parênteses nos comentários é o daqui):
 *  1. A aba Compras do Dashboard geral vira Suprimentos, com o cronograma. Acesso pelo mesmo módulo (chave
 *     `compras`), que passa a se chamar Suprimentos. Mostra as obras ativas liberadas à pessoa.
 *  2. Macrofluxo padrão: cadastro único das atividades padrão (código, nome, etapa da obra, ordem). Começa com as
 *     67 atividades do de-para do Bioma com o Tauá.
 *  3. De-para por obra: cada serviço da Linha de Balanço aponta para uma atividade padrão ou fica "fora do padrão".
 *     Vários serviços podem apontar para a mesma atividade. O sistema sugere pelo nome; a sugestão só vale depois
 *     de confirmada. A ligação fica no NOME do serviço e sobrevive à reimportação do Prevision.
 *  4. Fluxos padrão: cada serviço de um fluxo fica ligado a uma atividade padrão; a obra lançada por fluxo nasce
 *     com o de-para feito.
 *  5. Insumos e lead times: cadastro único com nome, tipo, fluxo interno (dias de cada etapa), dias do fornecedor
 *     depois da assinatura e a fonte. Edita quem tem o módulo; cada mudança fica no histórico.
 *  6. Lead time por obra: um insumo pode ter dias de fornecedor próprios numa obra.
 *  7. Insumos por atividade, para todas as obras; numa obra dá para acrescentar ou tirar um insumo só ali.
 *  8. Contratação = obra × insumo; quando o insumo aparece em etapas diferentes da obra, uma por etapa (frente).
 *  9. Necessidade em obra = início do primeiro bloco entre os serviços da obra ligados às atividades que levam o
 *     insumo; o consumo vai até o fim do último bloco.
 * 10. A conta corre de trás para frente em dias úteis do calendário da obra (sem calendário: segunda a sexta).
 *     "Começar até" = necessidade − antecedência total; cada etapa interna ocupa a sua faixa a partir daí; a
 *     assinatura é o fim do contrato; o fornecedor vai da assinatura à necessidade. A Linha de Balanço é lida na
 *     hora: se ela muda, as datas mudam e a etapa registrada continua a mesma.
 * 11. Etapa, responsável e próxima ação em cada contratação. O responsável vem sugerido pela etapa. Cada troca
 *     fica no histórico.
 * 12. Situação: atrasada, começar em até 30 dias, próximos 90 dias, programada, em andamento, contratada, serviço
 *     iniciado (fora da lista até alguém registrar a etapa), sem data.
 * 13. Cotar junto: o mesmo insumo em duas ou mais obras com "começar até" a até 60 dias um do outro.
 * 14. O Quadro de Restrições volta a ser só da obra: sai o "Pacote de compra" do card; a etiqueta EQP fica.
 * 15. Os mesmos números em todo lugar: Dashboard geral, aba 0, PDF, resumo semanal e Claudia leem esta conta.
 * D2. Equipamento é linha própria na Linha de Balanço (local "Equipamentos"), como o Tauá faz.
 * D6. As linhas que faltam (equipamentos, prumadas, acabamentos finais) entram depois como fluxos novos: até lá o
 *     aviso da Linha de Balanço diz o que falta (`missingStandardActivities`).
 * D7. Entram no cronograma as obras com pelo menos um serviço ligado (Tauá, Bioma e Sonatta já; as demais quando
 *     alguém fizer o de-para delas).
 * D8. Mão de obra existe no cadastro desde já; o cronograma abre só com material e equipamento. */

export const SUPPLY_MIGRATION_MESSAGE =
  'O cronograma de suprimentos ainda não está disponível neste banco: falta aplicar a migração 0078 (supabase/migrations/0078_supply_schedule.sql).';

// ─── Texto ──────────────────────────────────────────────────────────────────────

/** Sem acento, minúsculo e com espaços simples: a chave do serviço no de-para (`lob_service_standards.service_key`)
 * e a comparação de nomes. A mesma conta do script de dados de 15/12. */
export const normalizeText = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
export const serviceKey = (serviceName: string) => normalizeText(serviceName);

// ─── Tipos de insumo, etapas e situações ────────────────────────────────────────

export const SUPPLY_KINDS = ['mat', 'eqp', 'mo'] as const;
export type SupplyKind = (typeof SUPPLY_KINDS)[number];
export const SUPPLY_KIND_TAGS: Record<SupplyKind, string> = { mat: 'MAT', eqp: 'EQP', mo: 'MO' };
export const SUPPLY_KIND_LABELS: Record<SupplyKind, string> = { mat: 'Material', eqp: 'Equipamento', mo: 'Mão de obra' };
export const isSupplyKind = (value: unknown): value is SupplyKind => SUPPLY_KINDS.includes(value as SupplyKind);
/** D8: o cronograma abre só com material e equipamento; a mão de obra aparece ao marcar o filtro. */
export const DEFAULT_SUPPLY_KINDS: readonly SupplyKind[] = ['mat', 'eqp'];

/** As cinco etapas do fluxo interno, na ordem (planilha "Macrorestrições e prazos de contratação" de 15/12). */
export const INTERNAL_STEPS = ['eap', 'alcada1', 'cotacao', 'alcada2', 'contrato'] as const;
export type InternalStep = (typeof INTERNAL_STEPS)[number];
export const INTERNAL_STEP_LABELS: Record<InternalStep, string> = {
  eap: 'EAP',
  alcada1: '1ª alçada',
  cotacao: 'Cotação',
  alcada2: '2ª alçada',
  contrato: 'Contrato',
};
export type StepDays = Record<InternalStep, number>;
/** Os dois perfis da planilha. Um insumo com outros dias é "personalizado". */
export const INTERNAL_PROFILES = {
  padrao: { label: 'Padrão', days: { eap: 15, alcada1: 5, cotacao: 15, alcada2: 3, contrato: 5 } },
  critico: { label: 'Crítico', days: { eap: 20, alcada1: 7, cotacao: 25, alcada2: 5, contrato: 7 } },
} as const satisfies Record<string, { label: string; days: StepDays }>;
export type InternalProfile = keyof typeof INTERNAL_PROFILES | 'personalizado';
export const internalDays = (days: StepDays) => INTERNAL_STEPS.reduce((sum, step) => sum + days[step], 0);
export function internalProfileOf(days: StepDays): InternalProfile {
  for (const [key, profile] of Object.entries(INTERNAL_PROFILES))
    if (INTERNAL_STEPS.every(step => profile.days[step] === days[step])) return key as keyof typeof INTERNAL_PROFILES;
  return 'personalizado';
}

/** Etapa registrada de uma contratação (regra 11). */
export const CONTRACT_STEPS = ['nao_iniciada', ...INTERNAL_STEPS, 'contratada', 'entregue'] as const;
export type ContractStep = (typeof CONTRACT_STEPS)[number];
export const CONTRACT_STEP_LABELS: Record<ContractStep, string> = {
  nao_iniciada: 'Não iniciada',
  ...INTERNAL_STEP_LABELS,
  contratada: 'Contratada',
  entregue: 'Entregue',
};
export const isContractStep = (value: unknown): value is ContractStep => CONTRACT_STEPS.includes(value as ContractStep);
export const isInternalStep = (value: unknown): value is InternalStep => INTERNAL_STEPS.includes(value as InternalStep);
/** Responsável sugerido por etapa (planilha de 15/12). A tela preenche quando o campo está vazio. */
export const STEP_RESPONSIBLE: Record<ContractStep, string> = {
  nao_iniciada: '',
  eap: 'Engenharia da obra',
  alcada1: 'Custos',
  cotacao: 'Suprimentos',
  alcada2: 'Alçada competente',
  contrato: 'Suprimentos e partes',
  contratada: 'Fornecedor e obra',
  entregue: 'Fornecedor e obra',
};
/** Opções da lista de responsável; texto livre também vale (até `SUPPLY_LIMITS.responsible`). */
export const RESPONSIBLE_OPTIONS: readonly string[] = [
  'Engenharia da obra',
  'Custos',
  'Suprimentos',
  'Alçada competente',
  'Suprimentos e partes',
  'Fornecedor e obra',
];

export const SUPPLY_SITUATIONS = [
  'atrasada',
  'urgente',
  'proximos_90',
  'programada',
  'andamento',
  'contratada',
  'iniciado',
  'sem_data',
] as const;
export type SupplySituation = (typeof SUPPLY_SITUATIONS)[number];
export const SUPPLY_SITUATION_LABELS: Record<SupplySituation, string> = {
  atrasada: 'Atrasada',
  urgente: 'Começar em até 30 dias',
  proximos_90: 'Próximos 90 dias',
  programada: 'Programada',
  andamento: 'Em andamento',
  contratada: 'Contratada',
  iniciado: 'Serviço iniciado',
  sem_data: 'Sem data',
};
/** Ordem de gravidade, da pior para a melhor: a lista e os resumos ordenam por ela. */
export const SUPPLY_SITUATION_ORDER: Record<SupplySituation, number> = Object.fromEntries(
  SUPPLY_SITUATIONS.map((s, i) => [s, i]),
) as Record<SupplySituation, number>;

/** Regra 12 e 13, em dias CORRIDOS a partir de hoje. */
export const SUPPLY_URGENT_DAYS = 30;
export const SUPPLY_SOON_DAYS = 90;
export const SUPPLY_TOGETHER_DAYS = 60;

export const SUPPLY_LIMITS = {
  name: 120,
  code: 12,
  stage: 80,
  source: 300,
  /** Teto de cada etapa e do fornecedor, em dias úteis. */
  days: 999,
  responsible: 80,
  nextAction: 300,
} as const;

// ─── Cadastros ──────────────────────────────────────────────────────────────────

interface Stamped {
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}

/** Atividade padrão do macrofluxo (regra 2). `code` é a sigla (EST, ALV…), repetível; o nome é único. */
export interface StandardActivity extends Stamped {
  id: string;
  code: string;
  name: string;
  stage: string;
  orderIndex: number;
  active: boolean;
}

/** Insumo (regra 5). Antecedência total = soma de `stepDays` + `supplierDays` (ou o da obra, regra 6). */
export interface SupplyItem extends Stamped {
  id: string;
  name: string;
  kind: SupplyKind;
  stepDays: StepDays;
  supplierDays: number;
  /** O fornecedor confirmou o prazo depois da assinatura; falso = "a confirmar" (riscado na tela). */
  supplierConfirmed: boolean;
  /** De onde veio o número ("Cadastro do Suprimentos, 10/12/2026"). */
  source: string;
  active: boolean;
  orderIndex: number;
}

/** Dias do fornecedor próprios de uma obra (regra 6). */
export interface SupplyItemOverride {
  itemId: string;
  workId: string;
  supplierDays: number;
  source: string;
  updatedBy: string;
  updatedAt: string;
}

/** Insumo de uma atividade padrão, para todas as obras (regra 7). */
export interface RecipeLink {
  activityId: string;
  itemId: string;
}

/** Numa obra, acrescentar ou tirar um insumo de uma atividade (regra 7). */
export type RecipeExceptionMode = 'add' | 'remove';
export interface RecipeException {
  workId: string;
  activityId: string;
  itemId: string;
  mode: RecipeExceptionMode;
  updatedBy: string;
  updatedAt: string;
}

/** De-para gravado de um serviço (regra 3). `activityId: null` = fora do padrão. */
export interface ServiceStandardLink {
  workId: string;
  serviceKey: string;
  serviceName: string;
  activityId: string | null;
  updatedBy: string;
  updatedAt: string;
}

/** "Não se aplica nesta obra": a atividade sai do aviso da Linha de Balanço. */
export interface ActivityExclusion {
  workId: string;
  activityId: string;
  createdBy: string;
  createdAt: string;
}

/** Etapa registrada de uma contratação (regra 11). `front` vazio = contratação única do insumo na obra. */
export interface SupplyContract extends Stamped {
  id: string;
  workId: string;
  itemId: string;
  front: string;
  step: ContractStep;
  responsible: string;
  nextAction: string;
  nextActionOn?: LocalDate;
}

/** O que vale para todas as obras. */
export interface SupplyCatalog {
  activities: StandardActivity[];
  items: SupplyItem[];
  recipe: RecipeLink[];
  overrides: SupplyItemOverride[];
}

// ─── Entrada da conta, por obra ─────────────────────────────────────────────────

/** Um serviço da Linha de Balanço com os blocos já resumidos (`summarizeServiceBlocks`). */
export interface SupplyServiceInput {
  id: string;
  name: string;
  blocks: number;
  /** Início planejado do primeiro bloco. Ausente = serviço sem bloco. */
  firstStart?: LocalDate;
  /** Último dia trabalhado do último bloco (término planejado). */
  lastFinish?: LocalDate;
  /** Início real mais cedo entre os blocos, quando algum já começou. */
  firstActualStart?: LocalDate;
}

/** Bloco como a conta precisa: início planejado, duração em dias úteis e início real. */
export interface SupplyBlockInput {
  serviceId: string;
  start: LocalDate;
  durationDays: number;
  actualStart?: LocalDate;
}

export interface SupplyWorkInput {
  workId: string;
  code: string;
  name: string;
  /** A obra tem as tabelas da Linha de Balanço (0038). */
  lobAvailable: boolean;
  /** Calendário gravado da obra; ausente = segunda a sexta sem feriados. */
  calendar?: LobCalendar;
  services: SupplyServiceInput[];
  links: ServiceStandardLink[];
  /** Ligações vindas dos fluxos LANÇADOS nesta obra (regra 4): chave do serviço → atividades que os fluxos dão. */
  flowLinks: { serviceKey: string; activityIds: string[] }[];
  exclusions: string[];
  exceptions: RecipeException[];
  contracts: SupplyContract[];
}

/** Resume os blocos de cada serviço: quantos, primeiro início, último término e primeiro início real. */
export function summarizeServiceBlocks(
  services: readonly { id: string; name: string }[],
  blocks: readonly SupplyBlockInput[],
  calendar?: LobCalendar,
): SupplyServiceInput[] {
  const byService = new Map<string, SupplyBlockInput[]>();
  for (const block of blocks) {
    const list = byService.get(block.serviceId);
    if (list) list.push(block);
    else byService.set(block.serviceId, [block]);
  }
  return services.map(service => {
    const own = byService.get(service.id) ?? [];
    const out: SupplyServiceInput = { id: service.id, name: service.name, blocks: own.length };
    for (const block of own) {
      const finish = activityFinish({ start: block.start, durationDays: Math.max(1, block.durationDays) }, calendar);
      if (!out.firstStart || block.start < out.firstStart) out.firstStart = block.start;
      if (!out.lastFinish || finish > out.lastFinish) out.lastFinish = finish;
      if (block.actualStart && (!out.firstActualStart || block.actualStart < out.firstActualStart))
        out.firstActualStart = block.actualStart;
    }
    return out;
  });
}

// ─── De-para (regras 3 e 4) ─────────────────────────────────────────────────────

/** De onde veio a ligação de um serviço: gravada na obra, herdada do fluxo lançado, só sugerida, ou nenhuma. */
export type MappingSource = 'manual' | 'fluxo' | 'sugestao' | 'nenhuma';
export const MAPPING_SOURCE_LABELS: Record<MappingSource, string> = {
  manual: 'Ligado na obra',
  fluxo: 'Pelo fluxo lançado',
  sugestao: 'Sugestão, a confirmar',
  nenhuma: 'Sem ligação',
};

export interface ResolvedService extends SupplyServiceInput {
  key: string;
  /** A atividade que VALE para a conta: só `manual` e `fluxo` (a sugestão não conta, regra 3). */
  activityId: string | null;
  /** Gravado como "fora do padrão". */
  outside: boolean;
  source: MappingSource;
  /** Sugestão pelo nome (ou pela ligação igual em outra obra) quando nada vale ainda. */
  suggestionId?: string;
}

/** Tira a sigla do Prevision ("EST - "), a torre no fim ("T1", "Torre 2") e o que não é letra ou número. */
export function comparableName(name: string): string {
  return normalizeText(name)
    .replace(/^[a-z]{2,4}\s*-\s*/, '')
    .replace(/\s*(-\s*)?\b(t|torre)\s*\d+$/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
const words = (name: string) =>
  new Set(
    comparableName(name)
      .split(' ')
      .filter(w => w.length >= 3),
  );

/** Atividade sugerida para um nome de serviço: a ligação gravada para o mesmo nome em outra obra; senão o nome
 * igual ao da atividade (sem sigla e sem torre); senão a de mais palavras em comum (metade ou mais). */
export function suggestStandardActivity(
  serviceName: string,
  activities: readonly StandardActivity[],
  knownLinks?: ReadonlyMap<string, string>,
): string | undefined {
  const active = activities.filter(a => a.active);
  const known = knownLinks?.get(serviceKey(serviceName));
  if (known && active.some(a => a.id === known)) return known;
  const target = comparableName(serviceName);
  if (!target) return undefined;
  const exact = active.find(a => comparableName(a.name) === target);
  if (exact) return exact.id;
  const mine = words(serviceName);
  if (!mine.size) return undefined;
  let best: { id: string; score: number } | undefined;
  for (const activity of active) {
    const theirs = words(activity.name);
    if (!theirs.size) continue;
    let common = 0;
    for (const w of mine) if (theirs.has(w)) common++;
    const score = common / Math.max(mine.size, theirs.size);
    if (score >= 0.5 && (!best || score > best.score)) best = { id: activity.id, score };
  }
  return best?.id;
}

/** Ligações gravadas em TODAS as obras, por chave do serviço, quando só há uma atividade para aquele nome: a base
 * da sugestão "igual em outra obra". */
export function knownLinksByKey(links: readonly ServiceStandardLink[]): Map<string, string> {
  const seen = new Map<string, Set<string>>();
  for (const link of links) {
    if (!link.activityId) continue;
    const set = seen.get(link.serviceKey) ?? new Set<string>();
    set.add(link.activityId);
    seen.set(link.serviceKey, set);
  }
  const out = new Map<string, string>();
  for (const [key, set] of seen) if (set.size === 1) out.set(key, [...set][0]);
  return out;
}

/** O de-para de cada serviço da obra: gravado → do fluxo lançado (uma atividade só) → sugestão → nenhuma. Atividade
 * inativa ou apagada não vale: o serviço volta para a sugestão. */
export function resolveServiceStandards(
  work: Pick<SupplyWorkInput, 'services' | 'links' | 'flowLinks'>,
  activities: readonly StandardActivity[],
  knownLinks?: ReadonlyMap<string, string>,
): ResolvedService[] {
  const activeIds = new Set(activities.filter(a => a.active).map(a => a.id));
  const links = new Map(work.links.map(l => [l.serviceKey, l]));
  const flows = new Map<string, Set<string>>();
  for (const f of work.flowLinks) {
    const set = flows.get(f.serviceKey) ?? new Set<string>();
    for (const id of f.activityIds) if (activeIds.has(id)) set.add(id);
    flows.set(f.serviceKey, set);
  }
  return work.services.map(service => {
    const key = serviceKey(service.name);
    const link = links.get(key);
    if (link && link.activityId === null) return { ...service, key, activityId: null, outside: true, source: 'manual' };
    if (link && link.activityId && activeIds.has(link.activityId))
      return { ...service, key, activityId: link.activityId, outside: false, source: 'manual' };
    const fromFlow = flows.get(key);
    if (fromFlow?.size === 1) return { ...service, key, activityId: [...fromFlow][0], outside: false, source: 'fluxo' };
    const suggestionId = suggestStandardActivity(service.name, activities, knownLinks);
    return suggestionId
      ? { ...service, key, activityId: null, outside: false, source: 'sugestao', suggestionId }
      : { ...service, key, activityId: null, outside: false, source: 'nenhuma' };
  });
}

/** D7: a obra entra no cronograma quando tem pelo menos um serviço ligado (gravado ou pelo fluxo). */
export const inSupplySchedule = (resolved: readonly ResolvedService[]) => resolved.some(s => s.activityId !== null);

// ─── Insumos por atividade na obra (regra 7) ────────────────────────────────────

/** Atividade → insumos que valem na obra: a receita geral das atividades e insumos ativos, sem as atividades que
 * "não se aplicam", com as exceções da obra (acrescentar ou tirar). */
export function effectiveRecipe(
  catalog: Pick<SupplyCatalog, 'activities' | 'items' | 'recipe'>,
  work: Pick<SupplyWorkInput, 'exclusions' | 'exceptions'>,
): Map<string, Set<string>> {
  const activeActivities = new Set(catalog.activities.filter(a => a.active).map(a => a.id));
  const activeItems = new Set(catalog.items.filter(i => i.active).map(i => i.id));
  const excluded = new Set(work.exclusions);
  const out = new Map<string, Set<string>>();
  const add = (activityId: string, itemId: string) => {
    if (!activeActivities.has(activityId) || !activeItems.has(itemId) || excluded.has(activityId)) return;
    const set = out.get(activityId) ?? new Set<string>();
    set.add(itemId);
    out.set(activityId, set);
  };
  for (const link of catalog.recipe) add(link.activityId, link.itemId);
  for (const ex of work.exceptions) if (ex.mode === 'add') add(ex.activityId, ex.itemId);
  for (const ex of work.exceptions) if (ex.mode === 'remove') out.get(ex.activityId)?.delete(ex.itemId);
  for (const [id, set] of out) if (!set.size) out.delete(id);
  return out;
}

// ─── A conta (regras 8 a 13) ────────────────────────────────────────────────────

export interface SupplyMilestone {
  step: InternalStep;
  from: LocalDate;
  to: LocalDate;
  /** Dias úteis da etapa. */
  days: number;
}

/** Uma contratação no cronograma. Sem data (`hasDate: false`) só traz obra, insumo, frente e as atividades que
 * faltam na Linha de Balanço. */
export interface SupplyRow {
  /** `workId|itemId|front`: a chave da contratação na tela e no banco (`supply_contracts`). */
  key: string;
  workId: string;
  workCode: string;
  workName: string;
  itemId: string;
  itemName: string;
  kind: SupplyKind;
  /** Etapa da obra quando o insumo aparece em mais de uma; vazia senão (regra 8). */
  front: string;
  /** As atividades da obra que levam o insumo e têm serviço com bloco, com os serviços ligados a cada uma. */
  activities: {
    activityId: string;
    activityName: string;
    services: { serviceId: string; name: string; blocks: number; firstStart: LocalDate; lastFinish: LocalDate }[];
  }[];
  /** As atividades que levam o insumo e a obra não tem (ou tem sem bloco) na Linha de Balanço. */
  missingActivities: { activityId: string; activityName: string }[];
  hasDate: boolean;
  /** Necessidade em obra: início do primeiro bloco (regra 9). */
  need?: LocalDate;
  /** Fim do consumo: término do último bloco. */
  end?: LocalDate;
  /** Antecedência total, fluxo interno e fornecedor, em dias úteis. */
  leadDays?: number;
  internalDays?: number;
  supplierDays?: number;
  supplierConfirmed?: boolean;
  /** Fonte do número: a da obra (regra 6) ou a do insumo. */
  source?: string;
  /** O fornecedor vem do lead time próprio da obra. */
  leadFromWork?: boolean;
  /** "Começar até" (regra 10). */
  start?: LocalDate;
  /** Assinatura: fim do contrato. */
  signature?: LocalDate;
  milestones?: SupplyMilestone[];
  /** Dias corridos de hoje até "começar até" (negativo = já passou). */
  daysToStart?: number;
  /** Algum serviço da contratação já começou (início real) ou a necessidade já passou. */
  serviceStarted: boolean;
  contract?: SupplyContract;
  step: ContractStep;
  /** Fim previsto da etapa registrada, quando é uma das cinco internas. */
  stepDue?: LocalDate;
  situation: SupplySituation;
  /** Regra 13: o mesmo insumo em outra obra com "começar até" a até 60 dias. */
  together: { workId: string; workCode: string; workName: string; start: LocalDate; front: string }[];
}

export const supplyRowKey = (workId: string, itemId: string, front: string) => `${workId}|${itemId}|${front}`;

const calendarDaysBetween = (from: LocalDate, to: LocalDate) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Datas de uma contratação a partir da necessidade (regra 10). */
export function supplyDates(
  need: LocalDate,
  stepDays: StepDays,
  supplierDays: number,
  calendar?: LobCalendar,
): { start: LocalDate; signature: LocalDate; milestones: SupplyMilestone[]; leadDays: number; internalDays: number } {
  const internal = internalDays(stepDays);
  const leadDays = internal + supplierDays;
  const start = addWorkdays(need, -leadDays, calendar);
  const milestones: SupplyMilestone[] = [];
  let cursor = start;
  for (const step of INTERNAL_STEPS) {
    const to = addWorkdays(cursor, stepDays[step], calendar);
    milestones.push({ step, from: cursor, to, days: stepDays[step] });
    cursor = to;
  }
  return { start, signature: cursor, milestones, leadDays, internalDays: internal };
}

/** Situação de uma contratação com data (regra 12). */
export function supplySituation(
  row: Pick<SupplyRow, 'daysToStart' | 'serviceStarted' | 'milestones'> & { step: ContractStep },
  today: LocalDate,
): { situation: SupplySituation; stepDue?: LocalDate } {
  if (row.step === 'contratada' || row.step === 'entregue') return { situation: 'contratada' };
  if (isInternalStep(row.step)) {
    const due = row.milestones?.find(m => m.step === row.step)?.to;
    return { situation: due && due < today ? 'atrasada' : 'andamento', ...(due ? { stepDue: due } : {}) };
  }
  if (row.serviceStarted) return { situation: 'iniciado' };
  const days = row.daysToStart ?? 0;
  if (days < 0) return { situation: 'atrasada' };
  if (days <= SUPPLY_URGENT_DAYS) return { situation: 'urgente' };
  if (days <= SUPPLY_SOON_DAYS) return { situation: 'proximos_90' };
  return { situation: 'programada' };
}

/** As contratações de uma obra (regras 8 a 12; o "cotar junto" é de `computeSupplyRows`). */
export function computeWorkSupplyRows(
  catalog: SupplyCatalog,
  work: SupplyWorkInput,
  today: LocalDate,
  knownLinks?: ReadonlyMap<string, string>,
): SupplyRow[] {
  const resolved = resolveServiceStandards(work, catalog.activities, knownLinks);
  if (!inSupplySchedule(resolved)) return [];
  const recipe = effectiveRecipe(catalog, work);
  const activities = new Map(catalog.activities.map(a => [a.id, a]));
  const items = new Map(catalog.items.map(i => [i.id, i]));
  const overrides = new Map(catalog.overrides.filter(o => o.workId === work.workId).map(o => [o.itemId, o]));
  const contracts = new Map(work.contracts.map(c => [supplyRowKey(c.workId, c.itemId, c.front), c]));
  const servicesByActivity = new Map<string, ResolvedService[]>();
  for (const s of resolved) {
    if (!s.activityId) continue;
    const list = servicesByActivity.get(s.activityId) ?? [];
    list.push(s);
    servicesByActivity.set(s.activityId, list);
  }
  // Insumo → atividades que o levam nesta obra, e as etapas dessas atividades (regra 8).
  const activitiesByItem = new Map<string, string[]>();
  for (const [activityId, set] of recipe)
    for (const itemId of set) activitiesByItem.set(itemId, [...(activitiesByItem.get(itemId) ?? []), activityId]);
  const rows: SupplyRow[] = [];
  for (const [itemId, activityIds] of activitiesByItem) {
    const item = items.get(itemId);
    if (!item) continue;
    const stages = new Set(activityIds.map(id => activities.get(id)?.stage ?? ''));
    const fronts = new Map<string, string[]>();
    for (const id of activityIds) {
      const front = stages.size > 1 ? (activities.get(id)?.stage ?? '') : '';
      fronts.set(front, [...(fronts.get(front) ?? []), id]);
    }
    for (const [front, ids] of fronts) {
      const sorted = [...ids].sort((a, b) => (activities.get(a)?.orderIndex ?? 0) - (activities.get(b)?.orderIndex ?? 0));
      const row: SupplyRow = {
        key: supplyRowKey(work.workId, itemId, front),
        workId: work.workId,
        workCode: work.code,
        workName: work.name,
        itemId,
        itemName: item.name,
        kind: item.kind,
        front,
        activities: [],
        missingActivities: [],
        hasDate: false,
        serviceStarted: false,
        step: 'nao_iniciada',
        situation: 'sem_data',
        together: [],
      };
      let started = false;
      for (const id of sorted) {
        const activity = activities.get(id);
        const withBlocks = (servicesByActivity.get(id) ?? []).filter(s => s.firstStart && s.lastFinish);
        if (!withBlocks.length) {
          row.missingActivities.push({ activityId: id, activityName: activity?.name ?? id });
          continue;
        }
        row.activities.push({
          activityId: id,
          activityName: activity?.name ?? id,
          services: withBlocks.map(s => ({
            serviceId: s.id,
            name: s.name,
            blocks: s.blocks,
            firstStart: s.firstStart!,
            lastFinish: s.lastFinish!,
          })),
        });
        for (const s of withBlocks) {
          if (!row.need || s.firstStart! < row.need) row.need = s.firstStart;
          if (!row.end || s.lastFinish! > row.end) row.end = s.lastFinish;
          if (s.firstActualStart) started = true;
        }
      }
      const contract = contracts.get(row.key);
      if (contract) {
        row.contract = contract;
        row.step = contract.step;
      }
      // Contratada ou entregue vale mesmo sem data: o serviço pode ainda não ter blocos lançados.
      if (!row.need && (row.step === 'contratada' || row.step === 'entregue')) row.situation = 'contratada';
      if (row.need) {
        const override = overrides.get(itemId);
        const supplierDays = override ? override.supplierDays : item.supplierDays;
        const dates = supplyDates(row.need, item.stepDays, supplierDays, work.calendar);
        row.hasDate = true;
        row.leadDays = dates.leadDays;
        row.internalDays = dates.internalDays;
        row.supplierDays = supplierDays;
        row.supplierConfirmed = override ? false : item.supplierConfirmed;
        row.source = override ? override.source : item.source;
        row.leadFromWork = Boolean(override);
        row.start = dates.start;
        row.signature = dates.signature;
        row.milestones = dates.milestones;
        row.daysToStart = calendarDaysBetween(today, dates.start);
        row.serviceStarted = started || row.need <= today;
        const sit = supplySituation(row, today);
        row.situation = sit.situation;
        if (sit.stepDue) row.stepDue = sit.stepDue;
      }
      rows.push(row);
    }
  }
  return rows;
}

/** Ordem da lista: situação (pior primeiro), "começar até", obra, insumo. */
export const bySupplyUrgency = (a: SupplyRow, b: SupplyRow) =>
  SUPPLY_SITUATION_ORDER[a.situation] - SUPPLY_SITUATION_ORDER[b.situation] ||
  (a.start ?? '9999').localeCompare(b.start ?? '9999') ||
  a.workCode.localeCompare(b.workCode, 'pt-BR') ||
  a.itemName.localeCompare(b.itemName, 'pt-BR') ||
  a.front.localeCompare(b.front, 'pt-BR');

/** Todas as contratações das obras, com o "cotar junto" (regra 13): mesmo insumo, outra obra, as duas com data e
 * ainda a contratar (nem serviço iniciado nem contratada), "começar até" a até 60 dias corridos. */
export function computeSupplyRows(catalog: SupplyCatalog, works: readonly SupplyWorkInput[], today: LocalDate): SupplyRow[] {
  const known = knownLinksByKey(works.flatMap(w => w.links));
  const rows = works.flatMap(work => computeWorkSupplyRows(catalog, work, today, known));
  const open = (r: SupplyRow) => r.hasDate && r.situation !== 'iniciado' && r.situation !== 'contratada';
  const byItem = new Map<string, SupplyRow[]>();
  for (const row of rows) if (open(row)) byItem.set(row.itemId, [...(byItem.get(row.itemId) ?? []), row]);
  for (const list of byItem.values())
    for (const a of list)
      a.together = list
        .filter(b => b.workId !== a.workId && Math.abs(calendarDaysBetween(a.start!, b.start!)) <= SUPPLY_TOGETHER_DAYS)
        .map(b => ({ workId: b.workId, workCode: b.workCode, workName: b.workName, start: b.start!, front: b.front }));
  return rows.sort(bySupplyUrgency);
}

/** Registros de etapa que não casam com nenhuma contratação (a receita ou o de-para mudou depois). */
export function orphanContracts(rows: readonly SupplyRow[], works: readonly SupplyWorkInput[]): SupplyContract[] {
  const keys = new Set(rows.map(r => r.key));
  return works.flatMap(w => w.contracts).filter(c => !keys.has(supplyRowKey(c.workId, c.itemId, c.front)));
}

// ─── Resumos (regra 15) ─────────────────────────────────────────────────────────

export interface SupplyFilters {
  workIds?: readonly string[];
  kinds?: readonly SupplyKind[];
  /** Mostrar "serviço iniciado" (fica fora por padrão, regra 12). */
  includeStarted?: boolean;
}

export const filterSupplyRows = (rows: readonly SupplyRow[], filters: SupplyFilters = {}) =>
  rows.filter(
    r =>
      (!filters.workIds || filters.workIds.includes(r.workId)) &&
      (filters.kinds ?? DEFAULT_SUPPLY_KINDS).includes(r.kind) &&
      (filters.includeStarted || r.situation !== 'iniciado'),
  );

export interface SupplySummary {
  total: number;
  bySituation: Record<SupplySituation, number>;
  /** Com o selo "cotar junto". */
  together: number;
  /** As próximas a começar (atrasadas e de até 30 dias primeiro), no máximo `limit`. */
  next: SupplyRow[];
}

export function summarizeSupply(rows: readonly SupplyRow[], limit = 10): SupplySummary {
  const bySituation = Object.fromEntries(SUPPLY_SITUATIONS.map(s => [s, 0])) as Record<SupplySituation, number>;
  for (const r of rows) bySituation[r.situation]++;
  return {
    total: rows.length,
    bySituation,
    together: rows.filter(r => r.together.length).length,
    next: rows
      .filter(r => r.hasDate && r.situation !== 'contratada' && r.situation !== 'iniciado')
      .sort(bySupplyUrgency)
      .slice(0, limit),
  };
}

// ─── Aviso da Linha de Balanço (D6) ─────────────────────────────────────────────

export interface MissingStandardActivity {
  activityId: string;
  code: string;
  name: string;
  stage: string;
  /** `sem_servico` = nenhum serviço ligado; `sem_blocos` = ligado, mas sem bloco lançado. */
  reason: 'sem_servico' | 'sem_blocos';
  /** Insumos que a atividade leva na obra: a falta deixa essas contratações sem data. */
  items: { itemId: string; itemName: string; kind: SupplyKind }[];
}

export interface WorkStandardStatus {
  workId: string;
  inSchedule: boolean;
  totalServices: number;
  /** Serviços ligados (gravado ou pelo fluxo). */
  mappedServices: number;
  outsideServices: number;
  /** Serviços sem ligação, com ou sem sugestão. */
  unmappedServices: number;
  calendarMissing: boolean;
  /** Atividades padrão ativas que a obra não tem, em ordem do macrofluxo; sem as que "não se aplicam". */
  missing: MissingStandardActivity[];
  /** As que a obra marcou como "não se aplica". */
  excluded: { activityId: string; code: string; name: string; stage: string }[];
}

/** O que o aviso "Faltam atividades do macrofluxo padrão" da Linha de Balanço mostra, e o resumo do de-para da obra. */
export function workStandardStatus(
  catalog: SupplyCatalog,
  work: SupplyWorkInput,
  knownLinks?: ReadonlyMap<string, string>,
): WorkStandardStatus {
  const resolved = resolveServiceStandards(work, catalog.activities, knownLinks);
  const recipe = effectiveRecipe(catalog, work);
  const items = new Map(catalog.items.map(i => [i.id, i]));
  const excluded = new Set(work.exclusions);
  const present = new Map<string, boolean>();
  for (const s of resolved) if (s.activityId) present.set(s.activityId, present.get(s.activityId) || Boolean(s.firstStart));
  const ordered = [...catalog.activities]
    .filter(a => a.active)
    .sort((a, b) => a.orderIndex - b.orderIndex || a.name.localeCompare(b.name, 'pt-BR'));
  const missing: MissingStandardActivity[] = [];
  for (const a of ordered) {
    if (excluded.has(a.id) || present.get(a.id) === true) continue;
    missing.push({
      activityId: a.id,
      code: a.code,
      name: a.name,
      stage: a.stage,
      reason: present.has(a.id) ? 'sem_blocos' : 'sem_servico',
      items: [...(recipe.get(a.id) ?? [])]
        .map(id => items.get(id))
        .filter((i): i is SupplyItem => Boolean(i))
        .sort((x, y) => x.orderIndex - y.orderIndex)
        .map(i => ({ itemId: i.id, itemName: i.name, kind: i.kind })),
    });
  }
  return {
    workId: work.workId,
    inSchedule: inSupplySchedule(resolved),
    totalServices: resolved.length,
    mappedServices: resolved.filter(s => s.activityId).length,
    outsideServices: resolved.filter(s => s.outside).length,
    unmappedServices: resolved.filter(s => !s.activityId && !s.outside).length,
    calendarMissing: !work.calendar,
    missing,
    excluded: ordered.filter(a => excluded.has(a.id)).map(a => ({ activityId: a.id, code: a.code, name: a.name, stage: a.stage })),
  };
}

/** Etapas da obra na ordem do macrofluxo (a menor ordem de cada etapa). */
export function stagesInOrder(activities: readonly StandardActivity[]): string[] {
  const first = new Map<string, number>();
  for (const a of activities) if (!first.has(a.stage) || a.orderIndex < first.get(a.stage)!) first.set(a.stage, a.orderIndex);
  return [...first.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0], 'pt-BR')).map(([stage]) => stage);
}

// ─── Respostas das rotas ────────────────────────────────────────────────────────

export interface SupplyWorkSummary {
  workId: string;
  code: string;
  name: string;
  lobAvailable: boolean;
  status: WorkStandardStatus;
}

/** GET /api/suprimentos/geral (e o leitor do PDF, do resumo semanal, da aba 0 e da Claudia). */
export type SupplyPortfolioResponse =
  | {
      available: true;
      today: LocalDate;
      catalog: SupplyCatalog;
      works: SupplyWorkSummary[];
      rows: SupplyRow[];
      orphans: SupplyContract[];
      /** Obras cuja leitura falhou (ficam fora, sem derrubar as outras). */
      failedWorks: string[];
      /** Quem pediu edita cadastros e contratações (módulo Suprimentos). */
      canEdit: boolean;
      /** Nomes das pessoas que gravaram (id → nome), para "quem mudou". */
      people: Record<string, string>;
    }
  | { available: false; message: string };

/** GET /api/suprimentos/obra?workId=: o de-para, o aviso e as contratações de UMA obra (Linha de Balanço, aba 0,
 * Configurações › Macrofluxo padrão). */
export type SupplyWorkResponse =
  | {
      available: true;
      today: LocalDate;
      catalog: SupplyCatalog;
      work: SupplyWorkSummary;
      services: ResolvedService[];
      exceptions: RecipeException[];
      rows: SupplyRow[];
      /** Edita o de-para, o "não se aplica" e as exceções da obra: módulo Suprimentos, ou Longo prazo sem ser só leitura. */
      canEditWork: boolean;
      /** Edita os cadastros gerais e as contratações: módulo Suprimentos. */
      canEdit: boolean;
    }
  | { available: false; message: string };

// ─── Comandos (o que as telas mandam) ───────────────────────────────────────────

const fail = (message: string): never => {
  throw new Error(message);
};
const record = (input: unknown) => (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
const cleanText = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');
const isDays = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= SUPPLY_LIMITS.days;
const isLocalDate = (value: unknown): value is LocalDate =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && addDays(value, 0) === value;
const requiredId = (value: unknown, message: string) => (typeof value === 'string' && value ? value : fail(message));

export interface StandardActivityInput {
  code: string;
  name: string;
  stage: string;
  active: boolean;
}
export function normalizeStandardActivityInput(input: unknown): StandardActivityInput {
  const raw = record(input);
  const name = cleanText(raw.name) || fail('Informe o nome da atividade.');
  if (name.length > SUPPLY_LIMITS.name) fail(`O nome passa de ${SUPPLY_LIMITS.name} caracteres.`);
  const code = cleanText(raw.code).toUpperCase();
  if (code.length > SUPPLY_LIMITS.code) fail(`A sigla passa de ${SUPPLY_LIMITS.code} caracteres.`);
  const stage = cleanText(raw.stage) || fail('Informe a etapa da obra.');
  if (stage.length > SUPPLY_LIMITS.stage) fail(`A etapa passa de ${SUPPLY_LIMITS.stage} caracteres.`);
  if (raw.active !== undefined && typeof raw.active !== 'boolean') fail('Marcação de ativa inválida.');
  return { code, name, stage, active: raw.active === undefined ? true : (raw.active as boolean) };
}

export interface SupplyItemInput {
  name: string;
  kind: SupplyKind;
  stepDays: StepDays;
  supplierDays: number;
  supplierConfirmed: boolean;
  source: string;
  active: boolean;
}
export function normalizeSupplyItemInput(input: unknown): SupplyItemInput {
  const raw = record(input);
  const name = cleanText(raw.name) || fail('Informe o nome do insumo.');
  if (name.length > SUPPLY_LIMITS.name) fail(`O nome passa de ${SUPPLY_LIMITS.name} caracteres.`);
  const kind = isSupplyKind(raw.kind) ? raw.kind : fail('Escolha o tipo: material, equipamento ou mão de obra.');
  const days = record(raw.stepDays);
  const stepDays = {} as StepDays;
  for (const step of INTERNAL_STEPS) {
    const value = days[step];
    stepDays[step] = isDays(value) ? value : fail(`${INTERNAL_STEP_LABELS[step]}: de 0 a ${SUPPLY_LIMITS.days} dias úteis.`);
  }
  const supplierDays = isDays(raw.supplierDays) ? raw.supplierDays : fail(`Fornecedor: de 0 a ${SUPPLY_LIMITS.days} dias úteis.`);
  const source = cleanText(raw.source);
  if (source.length > SUPPLY_LIMITS.source) fail(`A fonte passa de ${SUPPLY_LIMITS.source} caracteres.`);
  if (raw.supplierConfirmed !== undefined && typeof raw.supplierConfirmed !== 'boolean') fail('Marcação de confirmado inválida.');
  if (raw.active !== undefined && typeof raw.active !== 'boolean') fail('Marcação de ativo inválida.');
  return {
    name,
    kind,
    stepDays,
    supplierDays,
    supplierConfirmed: raw.supplierConfirmed === true,
    source,
    active: raw.active === undefined ? true : (raw.active as boolean),
  };
}

/** Lead time próprio da obra (regra 6). `supplierDays: null` apaga e volta ao do insumo. */
export interface SupplyOverrideCommand {
  itemId: string;
  workId: string;
  supplierDays: number | null;
  source: string;
}
export function normalizeOverrideCommand(input: unknown): SupplyOverrideCommand {
  const raw = record(input);
  const itemId = requiredId(raw.itemId, 'Informe o insumo.');
  const workId = requiredId(raw.workId, 'Informe a obra.');
  const supplierDays =
    raw.supplierDays === null
      ? null
      : isDays(raw.supplierDays)
        ? raw.supplierDays
        : fail(`Fornecedor: de 0 a ${SUPPLY_LIMITS.days} dias úteis.`);
  const source = cleanText(raw.source);
  if (source.length > SUPPLY_LIMITS.source) fail(`A fonte passa de ${SUPPLY_LIMITS.source} caracteres.`);
  return { itemId, workId, supplierDays, source };
}

/** Os insumos de UMA atividade padrão, para todas as obras (regra 7): a lista inteira, que substitui a de antes. */
export interface RecipeCommand {
  activityId: string;
  itemIds: string[];
}
export function normalizeRecipeCommand(input: unknown): RecipeCommand {
  const raw = record(input);
  const activityId = requiredId(raw.activityId, 'Informe a atividade.');
  if (!Array.isArray(raw.itemIds)) fail('Lista de insumos inválida.');
  const itemIds = [...new Set((raw.itemIds as unknown[]).map(id => requiredId(id, 'Insumo inválido.')))];
  return { activityId, itemIds };
}

/** Exceção da obra numa atividade (regra 7). `mode: null` apaga a exceção. */
export interface RecipeExceptionCommand {
  workId: string;
  activityId: string;
  itemId: string;
  mode: RecipeExceptionMode | null;
}
export function normalizeRecipeExceptionCommand(input: unknown): RecipeExceptionCommand {
  const raw = record(input);
  const mode =
    raw.mode === null ? null : raw.mode === 'add' || raw.mode === 'remove' ? raw.mode : fail('Exceção inválida: acrescentar ou tirar.');
  return {
    workId: requiredId(raw.workId, 'Informe a obra.'),
    activityId: requiredId(raw.activityId, 'Informe a atividade.'),
    itemId: requiredId(raw.itemId, 'Informe o insumo.'),
    mode,
  };
}

/** De-para de serviços de UMA obra (regra 3). Cada item: `activityId` texto = ligar; `null` = fora do padrão;
 * `undefined` (campo ausente) = apagar a ligação gravada (volta ao fluxo ou à sugestão). */
export interface ServiceStandardsCommand {
  workId: string;
  links: { serviceName: string; activityId: string | null | undefined }[];
}
export function normalizeServiceStandardsCommand(input: unknown): ServiceStandardsCommand {
  const raw = record(input);
  const workId = requiredId(raw.workId, 'Informe a obra.');
  if (!Array.isArray(raw.links) || !raw.links.length) fail('Informe ao menos um serviço.');
  const seen = new Set<string>();
  const links: ServiceStandardsCommand['links'] = [];
  for (const item of raw.links as unknown[]) {
    const entry = record(item);
    const serviceName = cleanText(entry.serviceName) || fail('Serviço sem nome.');
    const key = serviceKey(serviceName);
    if (seen.has(key)) continue;
    seen.add(key);
    const activityId =
      !('activityId' in entry) || entry.activityId === undefined
        ? undefined
        : entry.activityId === null
          ? null
          : requiredId(entry.activityId, 'Atividade inválida.');
    links.push({ serviceName, activityId });
  }
  return { workId, links };
}

/** "Não se aplica nesta obra". */
export interface ActivityExclusionCommand {
  workId: string;
  activityId: string;
  excluded: boolean;
}
export function normalizeExclusionCommand(input: unknown): ActivityExclusionCommand {
  const raw = record(input);
  if (typeof raw.excluded !== 'boolean') fail('Marcação inválida.');
  return {
    workId: requiredId(raw.workId, 'Informe a obra.'),
    activityId: requiredId(raw.activityId, 'Informe a atividade.'),
    excluded: raw.excluded as boolean,
  };
}

/** Etapa, responsável e próxima ação de uma contratação (regra 11). */
export interface SupplyContractCommand {
  workId: string;
  itemId: string;
  front: string;
  step: ContractStep;
  responsible: string;
  nextAction: string;
  nextActionOn: LocalDate | null;
}
export function normalizeContractCommand(input: unknown): SupplyContractCommand {
  const raw = record(input);
  const step = isContractStep(raw.step) ? raw.step : fail('Etapa inválida.');
  const responsible = cleanText(raw.responsible);
  if (responsible.length > SUPPLY_LIMITS.responsible) fail(`O responsável passa de ${SUPPLY_LIMITS.responsible} caracteres.`);
  const nextAction = cleanText(raw.nextAction);
  if (nextAction.length > SUPPLY_LIMITS.nextAction) fail(`A próxima ação passa de ${SUPPLY_LIMITS.nextAction} caracteres.`);
  const on = raw.nextActionOn;
  const nextActionOn = on === null || on === undefined || on === '' ? null : isLocalDate(on) ? on : fail('Data da próxima ação inválida.');
  const front = typeof raw.front === 'string' ? cleanText(raw.front) : '';
  if (front.length > SUPPLY_LIMITS.stage) fail('Frente inválida.');
  return {
    workId: requiredId(raw.workId, 'Informe a obra.'),
    itemId: requiredId(raw.itemId, 'Informe o insumo.'),
    front,
    step,
    responsible,
    nextAction,
    nextActionOn,
  };
}

/** Registro vazio (não iniciada, sem responsável nem ação): gravar isso apaga a contratação registrada. */
export const isEmptyContract = (c: Pick<SupplyContractCommand, 'step' | 'responsible' | 'nextAction' | 'nextActionOn'>) =>
  c.step === 'nao_iniciada' && !c.responsible && !c.nextAction && !c.nextActionOn;

// ─── Histórico (regras 5 e 11) ──────────────────────────────────────────────────

/** `history_events.entity_type` das mudanças do cronograma de suprimentos. `entity_id`: o id da obra (de-para,
 * exceções, "não se aplica", lead time da obra, contratação) ou `supply-catalog` (insumos, atividades, receita). */
export const SUPPLY_HISTORY_ENTITY = 'supply';
export const SUPPLY_CATALOG_ENTITY_ID = 'supply-catalog';
export const SUPPLY_HISTORY_ACTIONS = [
  'set_standard_activity',
  'set_supply_item',
  'set_recipe',
  'set_override',
  'set_recipe_exception',
  'set_service_standards',
  'set_activity_exclusion',
  'set_contract',
] as const;
export type SupplyHistoryAction = (typeof SUPPLY_HISTORY_ACTIONS)[number];
