import { nameKey } from '../../domain/agent-briefing';
import { addDays } from '../../domain/long-term-plan';
import {
  CONTRACT_STEP_LABELS,
  filterSupplyRows,
  INTERNAL_STEP_LABELS,
  isInternalStep,
  SUPPLY_KIND_LABELS,
  SUPPLY_KIND_TAGS,
  SUPPLY_KINDS,
  SUPPLY_SITUATION_LABELS,
  SUPPLY_SITUATIONS,
  SUPPLY_SOON_DAYS,
  SUPPLY_TOGETHER_DAYS,
  SUPPLY_URGENT_DAYS,
  summarizeSupply,
  type SupplyKind,
  type SupplyPortfolioResponse,
  type SupplyRow,
  type SupplySituation,
  type SupplyWorkSummary,
} from '../../domain/supply';
import type { AgentToolSpec } from './agent-tools';

/** `consultar_suprimentos` (15/12/2026, regra 15 do modelo "Cronograma de suprimentos"): a Claudia geral lê o
 * cronograma de suprimentos de todas as obras liberadas à pessoa, o MESMO dado da aba Suprimentos do Dashboard geral
 * (`readSupplyPortfolio` → `computeSupplyRows`, de `src/domain/supply.ts`). Substitui `listar_compras_previstas`, da
 * central de compras de 09/12/2026, que saiu com ela. Funções puras: a despachante (`agent-global-tools.ts`) resolve
 * a obra e confere a entrada com `parseSupplyInput` antes de ler; o carregador entrega a resposta inteira e
 * `supplyReport` recorta e escreve. O retrato do topo conta as contratações no recorte da obra e do tipo (o mesmo
 * `filterSupplyRows` da tela, do PDF e do resumo semanal: material e equipamento, sem serviço iniciado, D8 e regra 12)
 * ANTES dos filtros de insumo, situação e dias, que valem só para a lista. Nada aqui grava: a etapa, o responsável e a
 * próxima ação se registram na janela da contratação da aba Suprimentos. */

// ─── Limites ────────────────────────────────────────────────────────────────────

/** Contratações na lista; o resto vira "e mais N". A linha tem ~200 caracteres: 50 cabem no corte da geral. */
export const MAX_SUPPLY_LINES = 50;
/** Contratações detalhadas no foco `contratacao`; mais que isso vira a lista curta para a pessoa escolher. */
export const MAX_SUPPLY_DETAILS = 4;
/** Atividades que faltam listadas por obra no foco `faltas` com "todas" as obras (numa obra só, todas). */
export const MAX_MISSING_PER_WORK = 12;
/** Janela máxima de `dias` (dois anos: a Linha de Balanço das obras vai até 2029). */
export const SUPPLY_MAX_DAYS = 730;

export const SUPPLY_FOCI = ['cronograma', 'contratacao', 'faltas', 'cotar_junto'] as const;
export type SupplyFocus = (typeof SUPPLY_FOCI)[number];
export const SUPPLY_SITUATION_FILTERS = [...SUPPLY_SITUATIONS, 'todas'] as const;
export type SupplySituationFilter = (typeof SUPPLY_SITUATION_FILTERS)[number];
export const SUPPLY_KIND_FILTERS = [...SUPPLY_KINDS, 'todos'] as const;
export type SupplyKindFilter = (typeof SUPPLY_KIND_FILTERS)[number];

// ─── Spec ───────────────────────────────────────────────────────────────────────

const situationGuide = SUPPLY_SITUATIONS.map(s => `${s} (${SUPPLY_SITUATION_LABELS[s]})`).join(', ');
const kindGuide = SUPPLY_KINDS.map(k => `${k} (${SUPPLY_KIND_LABELS[k]}, etiqueta ${SUPPLY_KIND_TAGS[k]})`).join(', ');

export const SUPPLY_TOOL_SPEC: AgentToolSpec = {
  name: 'consultar_suprimentos',
  description: `Consulta o cronograma de suprimentos (aba "Suprimentos" do Dashboard geral, desde 15/12/2026; substituiu a central de compras de 09/12/2026, que saiu com os "pacotes de compra"): as contratações que o Suprimentos precisa começar, obra a obra, com a data de "começar até". Uma contratação = obra × insumo (uma por etapa da obra, a "frente", quando o insumo aparece em etapas diferentes). A conta: cada serviço da Linha de Balanço (aba 1.1) é ligado a uma atividade do macrofluxo padrão (de-para da obra, em Configurações › Macrofluxo padrão, ou o campo "Atividade padrão" do fluxo); cada atividade leva insumos (Configurações › Suprimentos); necessidade em obra = início do primeiro bloco dos serviços ligados às atividades que levam o insumo; "começar até" = necessidade menos a antecedência (fluxo interno EAP, 1ª alçada, Cotação, 2ª alçada e Contrato, mais os dias do fornecedor depois da assinatura), contada de trás para frente em dias úteis do calendário da obra (sem calendário, segunda a sexta). A Linha de Balanço é lida na hora: mudou o cronograma, mudou a data. Situação, uma por contratação: ${situationGuide}. Atrasada = o "começar até" passou sem etapa registrada, ou a etapa registrada passou do fim previsto dela; Começar em até ${SUPPLY_URGENT_DAYS} dias e Próximos ${SUPPLY_SOON_DAYS} dias em dias corridos; Em andamento = etapa interna registrada dentro do prazo; Contratada = etapa Contratada ou Entregue; Serviço iniciado = um serviço já começou (ou a necessidade já passou) sem etapa registrada, fica fora por padrão; Sem data = falta na Linha de Balanço a atividade que leva o insumo. Cotar junto = o mesmo insumo em duas ou mais obras com "começar até" a até ${SUPPLY_TOGETHER_DAYS} dias um do outro. Entram só as obras ativas com pelo menos um serviço ligado ao macrofluxo padrão; o cronograma abre com material e equipamento (mão de obra só com "tipo"). Focos: cronograma (padrão: o retrato por situação e a lista por urgência, com começar até, necessidade, antecedência, etapa, responsável, próxima ação e cotar junto), contratacao (o detalhe de uma contratação: as datas de cada etapa, a assinatura, os serviços e blocos que dão a necessidade, a fonte do lead time e quem registrou por último; peça com "insumo" e, de preferência, "obra"), faltas (o que falta na Linha de Balanço de cada obra: as atividades do macrofluxo padrão sem serviço ou sem bloco e os insumos que ficam sem data por isso, o de-para e o calendário) e cotar_junto (os insumos com contratação em mais de uma obra na mesma janela). Use para "o que o Suprimentos precisa contratar", "contratações atrasadas", "quando começar a contratação do aço da Tauá", "em que etapa está a grua do Brizz", "o que falta na Linha de Balanço do Atmos para o cronograma de suprimentos" e "o que dá para cotar junto". Só leitura: a etapa, o responsável e a próxima ação se registram na janela da contratação da aba Suprimentos; insumos, lead times e insumos por atividade em Configurações › Suprimentos; o de-para em Configurações › Macrofluxo padrão. Só para quem tem o módulo Suprimentos (a chave antiga Compras).`,
  input_schema: {
    type: 'object',
    properties: {
      obra: {
        type: 'string',
        description:
          'Nome, sigla ou id de UMA obra, para só as contratações dela. Sem ela (ou "todas"), todas as obras ativas liberadas à pessoa, mesmo com uma obra da tela aberta: para a obra da tela, passe o nome dela.',
      },
      foco: {
        type: 'string',
        enum: [...SUPPLY_FOCI],
        description:
          'cronograma (padrão: retrato e lista), contratacao (detalhe de uma contratação; use com "insumo"), faltas (o que falta na Linha de Balanço da obra) ou cotar_junto (o mesmo insumo em mais de uma obra na mesma janela).',
      },
      insumo: {
        type: 'string',
        description:
          'Nome do insumo, ou parte dele, sem acento nem caixa (ex.: "aço", "concreto", "grua"); vale também a frente (etapa da obra). Filtra a lista e escolhe a contratação do foco contratacao.',
      },
      situacao: {
        type: 'string',
        enum: [...SUPPLY_SITUATION_FILTERS],
        description: `Só as contratações desta situação: ${situationGuide} ou todas (inclui serviço iniciado). Sem ela, as da tela: todas menos serviço iniciado.`,
      },
      tipo: {
        type: 'string',
        enum: [...SUPPLY_KIND_FILTERS],
        description: `Tipo do insumo: ${kindGuide} ou todos. Sem ele, material e equipamento, como a tela abre.`,
      },
      dias: {
        type: 'integer',
        minimum: 0,
        maximum: SUPPLY_MAX_DAYS,
        description: `Janela em dias corridos a partir de hoje: só as contratações com "começar até" até essa data (as já atrasadas entram; as sem data saem). Ex.: 30 para "o que precisa começar este mês". Até ${SUPPLY_MAX_DAYS}.`,
      },
    },
    additionalProperties: false,
  },
};

// ─── Entrada ────────────────────────────────────────────────────────────────────

export interface SupplyQuery {
  foco: SupplyFocus;
  insumo?: string;
  /** Ausente = as da tela (sem serviço iniciado); `todas` = tudo. */
  situacao?: SupplySituationFilter;
  /** Ausente = material e equipamento (D8). */
  tipo?: SupplyKindFilter;
  dias?: number;
}

const text = (value: unknown) =>
  typeof value === 'string' ? value.trim() : typeof value === 'number' && Number.isFinite(value) ? String(value) : '';

/** Confere foco, insumo, situação, tipo e dias (a obra a despachante resolve). Entrada inválida vira texto para o
 * modelo. A situação aceita a chave ("proximos_90") ou o rótulo da tela ("Próximos 90 dias"); o tipo, a chave ou a
 * etiqueta ("EQP"). */
export function parseSupplyInput(args: Record<string, unknown>): { ok: true; value: SupplyQuery } | { ok: false; error: string } {
  const value: SupplyQuery = { foco: 'cronograma' };
  const rawFocus = text(args.foco);
  if (rawFocus) {
    const key = nameKey(rawFocus).replace(/\s+/g, '_');
    const focus = SUPPLY_FOCI.find(
      f => f === key || (key === 'contratacoes' && f === 'contratacao') || (key === 'falta' && f === 'faltas'),
    );
    if (!focus) return { ok: false, error: `Foco "${rawFocus}" inválido: use ${SUPPLY_FOCI.join(', ')}.` };
    value.foco = focus;
  }
  const insumo = text(args.insumo);
  if (insumo) value.insumo = insumo;
  const rawSituation = text(args.situacao);
  if (rawSituation) {
    const key = nameKey(rawSituation);
    const situation =
      (SUPPLY_SITUATION_FILTERS as readonly string[]).find(s => s === key.replace(/\s+/g, '_')) ??
      SUPPLY_SITUATIONS.find(s => nameKey(SUPPLY_SITUATION_LABELS[s]) === key);
    if (!situation) return { ok: false, error: `Situação "${rawSituation}" inválida: use ${SUPPLY_SITUATION_FILTERS.join(', ')}.` };
    value.situacao = situation as SupplySituationFilter;
  }
  const rawKind = text(args.tipo);
  if (rawKind) {
    const key = nameKey(rawKind);
    const kind =
      (SUPPLY_KIND_FILTERS as readonly string[]).find(k => k === key) ??
      SUPPLY_KINDS.find(k => nameKey(SUPPLY_KIND_TAGS[k]) === key || nameKey(SUPPLY_KIND_LABELS[k]) === key);
    if (!kind) return { ok: false, error: `Tipo "${rawKind}" inválido: use ${SUPPLY_KIND_FILTERS.join(', ')}.` };
    value.tipo = kind as SupplyKindFilter;
  }
  if (args.dias !== undefined && args.dias !== null && args.dias !== '') {
    const dias = Number(args.dias);
    if (!Number.isInteger(dias) || dias < 0 || dias > SUPPLY_MAX_DAYS)
      return { ok: false, error: `"dias" vai de 0 a ${SUPPLY_MAX_DAYS} (dias corridos a partir de hoje).` };
    value.dias = dias;
  }
  return { ok: true, value };
}

// ─── Textos ─────────────────────────────────────────────────────────────────────

type Portfolio = Extract<SupplyPortfolioResponse, { available: true }>;
export interface SupplyScope {
  /** A obra pedida; ausente = todas as obras da resposta. */
  work?: { id: string; name: string; code: string };
  /** Nomes das obras liberadas (id → nome), para dizer quais falharam: a resposta não traz a obra que falhou. */
  names?: Record<string, string>;
}

const dmy = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;
const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim();
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** Data de uma gravação (ISO) no fuso de Brasília. */
const stampDate = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso.slice(0, 10) : date.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
};
const workLabel = (w: { workCode?: string; code?: string; workName?: string; name?: string }) =>
  w.workCode || w.code || w.workName || w.name || '';

/** "em 12 dias", "há 3 dias", "hoje" (dias corridos até o "começar até"). */
export function supplyDaysText(days: number): string {
  if (days === 0) return 'hoje';
  return days > 0 ? `em ${plural(days, 'dia', 'dias')}` : `há ${plural(-days, 'dia', 'dias')}`;
}

/** "Aço CA-50 (MAT)" e, com frente, "Aço CA-50 (MAT) · frente Estrutura". */
const itemText = (row: SupplyRow) => `${oneLine(row.itemName)} (${SUPPLY_KIND_TAGS[row.kind]})${row.front ? ` · frente ${row.front}` : ''}`;

/** "Atrasada (há 12 dias)", "Em andamento (etapa Cotação até 20/01/2027)", "Começar em até 30 dias (em 9 dias)". */
export function supplySituationText(row: SupplyRow): string {
  const label = SUPPLY_SITUATION_LABELS[row.situation];
  if (row.stepDue && isInternalStep(row.step))
    return `${label} (etapa ${CONTRACT_STEP_LABELS[row.step]} até ${dmy(row.stepDue)}${row.situation === 'atrasada' ? ', passou' : ''})`;
  if (row.daysToStart !== undefined && (row.situation === 'atrasada' || row.situation === 'urgente' || row.situation === 'proximos_90'))
    return `${label} (${supplyDaysText(row.daysToStart)})`;
  return label;
}

/** "63 d.u. (interno 43 + fornecedor 20, a confirmar, lead time da obra)". */
export function supplyLeadText(row: SupplyRow): string {
  if (row.leadDays === undefined) return 'antecedência —';
  const notes = [row.supplierConfirmed ? '' : 'a confirmar', row.leadFromWork ? 'lead time da obra' : ''].filter(Boolean);
  return `antecedência ${row.leadDays} d.u. (interno ${row.internalDays ?? 0} + fornecedor ${row.supplierDays ?? 0}${notes.length ? `, ${notes.join(', ')}` : ''})`;
}

/** Etapa registrada, responsável e próxima ação: "etapa Cotação · Suprimentos · próxima ação: cobrar 3 propostas (até 20/12/2026)". */
export function supplyStepText(row: SupplyRow): string {
  const parts = [`etapa ${CONTRACT_STEP_LABELS[row.step]}`];
  if (row.contract?.responsible) parts.push(oneLine(row.contract.responsible));
  if (row.contract?.nextAction)
    parts.push(
      `próxima ação: ${oneLine(row.contract.nextAction)}${row.contract.nextActionOn ? ` (até ${dmy(row.contract.nextActionOn)})` : ''}`,
    );
  return parts.join(' · ');
}

const togetherText = (row: SupplyRow) =>
  row.together.length ? `cotar junto: ${row.together.map(t => `${workLabel(t)} ${dmy(t.start)}`).join(', ')}` : '';

/** Uma contratação em uma linha: "20/11/2026 · Atrasada (há 25 dias) · TAU · Aço CA-50 (MAT) · necessidade
 * 03/02/2027 · antecedência 63 d.u. (…) · etapa Não iniciada · cotar junto: BRZ 05/12/2026". Sem data: o que falta. */
export function supplyLine(row: SupplyRow): string {
  if (!row.hasDate)
    return `sem data · ${workLabel(row)} · ${itemText(row)} · falta na Linha de Balanço: ${
      row.missingActivities.map(a => a.activityName).join(', ') || 'atividade que leva o insumo'
    }`;
  return [
    dmy(row.start!),
    supplySituationText(row),
    workLabel(row),
    itemText(row),
    `necessidade ${dmy(row.need!)}`,
    supplyLeadText(row),
    supplyStepText(row),
    togetherText(row),
  ]
    .filter(Boolean)
    .join(' · ');
}

const SITUATION_PHRASES: Record<SupplySituation, [string, string]> = {
  atrasada: ['atrasada', 'atrasadas'],
  urgente: ['a começar em até 30 dias', 'a começar em até 30 dias'],
  proximos_90: ['nos próximos 90 dias', 'nos próximos 90 dias'],
  programada: ['programada', 'programadas'],
  andamento: ['em andamento', 'em andamento'],
  contratada: ['contratada', 'contratadas'],
  iniciado: ['com o serviço já iniciado', 'com o serviço já iniciado'],
  sem_data: ['sem data', 'sem data'],
};

/** "3 atrasadas, 2 a começar em até 30 dias, …" (só as situações com alguma). */
export function situationCountsText(bySituation: Record<SupplySituation, number>, skip: readonly SupplySituation[] = []): string {
  const parts = SUPPLY_SITUATIONS.filter(s => bySituation[s] > 0 && !skip.includes(s)).map(s => {
    const [one, many] = SITUATION_PHRASES[s];
    return `${bySituation[s]} ${bySituation[s] === 1 ? one : many}`;
  });
  return parts.length ? parts.join(', ') : 'nenhuma';
}

const kindsOf = (tipo: SupplyKindFilter | undefined): SupplyKind[] | undefined =>
  tipo === 'todos' ? [...SUPPLY_KINDS] : tipo ? [tipo] : undefined;
const kindsText = (kinds: readonly SupplyKind[] | undefined) =>
  !kinds
    ? 'material e equipamento'
    : kinds.length === SUPPLY_KINDS.length
      ? 'todos os tipos'
      : kinds.map(k => SUPPLY_KIND_LABELS[k].toLowerCase()).join(' e ');
const matches = (row: SupplyRow, query: string) => {
  const key = nameKey(query);
  return nameKey(row.itemName).includes(key) || (row.front !== '' && nameKey(row.front).includes(key));
};

// ─── Relatório ──────────────────────────────────────────────────────────────────

/** O texto da ferramenta e as obras lidas (para o custo). Puro. */
export function supplyReport(response: Portfolio, scope: SupplyScope, query: SupplyQuery): { text: string; workIds: string[] } {
  const { today } = response;
  const head = `Cronograma de suprimentos (aba Suprimentos do Dashboard geral) · hoje ${dmy(today)}`;
  const failed = new Set(response.failedWorks);
  if (scope.work && failed.has(scope.work.id))
    return {
      text: `${head}. Não foi possível ler a Linha de Balanço da obra ${scope.work.name} agora. Tente de novo em instantes.`,
      workIds: [],
    };
  const works = scope.work ? response.works.filter(w => w.workId === scope.work!.id) : response.works;
  if (scope.work && !works.length)
    return {
      text: `${head}. A obra ${scope.work.name} não entrou no cronograma de suprimentos: ele lê só as obras ativas liberadas à pessoa.`,
      workIds: [],
    };
  const workIds = works.map(w => w.workId);
  const scheduled = works.filter(w => w.status.inSchedule);
  const scopeText = scope.work
    ? `obra ${scope.work.name}${scope.work.code ? ` (${scope.work.code})` : ''}`
    : `${plural(scheduled.length, 'obra', 'obras')} no cronograma${scheduled.length ? ` (${scheduled.map(w => workLabel(w)).join(', ')})` : ''} de ${plural(works.length, 'obra lida', 'obras lidas')}`;
  const ids = new Set(workIds);
  const ofWorks = response.rows.filter(r => ids.has(r.workId));
  const lines = [`${head} · ${scopeText}.`];

  if (!response.catalog.items.some(i => i.active))
    lines.push('Nenhum insumo ativo cadastrado (Configurações › Suprimentos): sem insumo não há contratação.');
  if (scope.work && !scheduled.length)
    lines.push(
      `A obra ainda não está no cronograma: nenhum serviço da Linha de Balanço ligado a uma atividade do macrofluxo padrão (o de-para se faz em Configurações › Macrofluxo padrão, ou pelo campo "Atividade padrão" do fluxo lançado).`,
    );

  const body =
    query.foco === 'contratacao'
      ? contractDetail(ofWorks, query, response)
      : query.foco === 'faltas'
        ? missingReport(works, Boolean(scope.work))
        : query.foco === 'cotar_junto'
          ? togetherReport(ofWorks, query)
          : scheduleReport(ofWorks, query, today);
  lines.push(...body);

  // Avisos: o que o cronograma não mostra e o que não pôde ser lido.
  const notes: string[] = [];
  if (!scope.work) {
    const outside = works.filter(w => !w.status.inSchedule);
    if (outside.length)
      notes.push(
        `Fora do cronograma (nenhum serviço ligado ao macrofluxo padrão; o de-para se faz em Configurações › Macrofluxo padrão): ${outside.map(w => w.name).join(', ')}.`,
      );
  }
  const noLob = works.filter(w => !w.lobAvailable);
  if (noLob.length) notes.push(`Sem Linha de Balanço lançada: ${noLob.map(w => w.name).join(', ')}.`);
  const noCalendar = scheduled.filter(w => w.status.calendarMissing);
  if (noCalendar.length)
    notes.push(
      `Sem calendário gravado na Linha de Balanço (a conta usa segunda a sexta, sem feriados): ${noCalendar.map(w => workLabel(w)).join(', ')}.`,
    );
  if (query.foco !== 'faltas') {
    const missing = scheduled.filter(w => w.status.missing.length);
    if (missing.length)
      notes.push(
        `Faltam atividades do macrofluxo padrão na Linha de Balanço (deixam contratações sem data; foco "faltas" para o detalhe): ${missing
          .map(w => `${workLabel(w)} ${w.status.missing.length}`)
          .join(', ')}.`,
      );
  }
  const orphans = response.orphans.filter(o => ids.has(o.workId));
  if (orphans.length)
    notes.push(
      `${plural(orphans.length, 'etapa registrada não casa', 'etapas registradas não casam')} com nenhuma contratação (a receita ou o de-para mudou depois): confira na aba Suprimentos.`,
    );
  if (!scope.work && failed.size) {
    const names = response.failedWorks.map(id => scope.names?.[id]).filter((n): n is string => Boolean(n));
    notes.push(
      `Não foi possível ler agora (a leitura da Linha de Balanço falhou): ${names.length === failed.size ? names.join(', ') : plural(failed.size, 'obra', 'obras')}.`,
    );
  }
  if (notes.length) lines.push('', ...notes);
  return { text: lines.join('\n'), workIds };
}

/** Foco `cronograma`: o retrato por situação (recorte da obra e do tipo) e a lista filtrada, por urgência. */
function scheduleReport(ofWorks: readonly SupplyRow[], query: SupplyQuery, today: string): string[] {
  const kinds = kindsOf(query.tipo);
  const base = filterSupplyRows(ofWorks, { ...(kinds ? { kinds } : {}) });
  const summary = summarizeSupply(base, 0);
  const started = filterSupplyRows(ofWorks, { ...(kinds ? { kinds } : {}), includeStarted: true }).filter(
    r => r.situation === 'iniciado',
  ).length;
  const labor = kinds?.includes('mo') ? 0 : filterSupplyRows(ofWorks, { kinds: ['mo'] }).length;
  const out: string[] = [];
  const left = [
    started ? `${started} com o serviço já iniciado (situacao "todas" para ver)` : '',
    labor ? `${labor} de mão de obra (tipo "mo" ou "todos")` : '',
  ].filter(Boolean);
  out.push(
    `Retrato (${kindsText(kinds)}, sem serviço iniciado): ${plural(summary.total, 'contratação', 'contratações')}: ${situationCountsText(summary.bySituation)}. Cotar junto: ${summary.together}.${left.length ? ` Fora: ${left.join('; ')}.` : ''}`,
  );

  const filters: string[] = [];
  let list: SupplyRow[];
  if (query.situacao === 'todas') {
    list = filterSupplyRows(ofWorks, { ...(kinds ? { kinds } : {}), includeStarted: true });
    filters.push('todas as situações, inclusive serviço iniciado');
  } else if (query.situacao) {
    const situation = query.situacao;
    list = filterSupplyRows(ofWorks, { ...(kinds ? { kinds } : {}), includeStarted: true }).filter(r => r.situation === situation);
    filters.push(`situação ${SUPPLY_SITUATION_LABELS[situation]}`);
  } else list = [...base];
  if (query.tipo) filters.push(`tipo ${kindsText(kinds)}`);
  if (query.insumo) {
    const insumo = query.insumo;
    list = list.filter(r => matches(r, insumo));
    filters.push(`insumo "${insumo}"`);
  }
  if (query.dias !== undefined) {
    const limit = addDays(today, query.dias);
    list = list.filter(r => r.hasDate && r.start! <= limit);
    filters.push(`começar até ${dmy(limit)} (${plural(query.dias, 'dia', 'dias')} a partir de hoje, com as já atrasadas)`);
  }
  const filterText = filters.length
    ? `Filtros: ${filters.join('; ')}.`
    : 'Sem filtro: as contratações da tela (material e equipamento, sem serviço iniciado).';
  if (!list.length) {
    out.push(`${filterText} Nenhuma contratação nesse recorte.`);
    return out;
  }
  out.push(
    `${filterText} Lista (${plural(list.length, 'contratação', 'contratações')}, por urgência): começar até · situação · obra · insumo (etiqueta) · necessidade em obra · antecedência em dias úteis · etapa, responsável e próxima ação · cotar junto`,
  );
  for (const row of list.slice(0, MAX_SUPPLY_LINES)) out.push(supplyLine(row));
  if (list.length > MAX_SUPPLY_LINES)
    out.push(`e mais ${list.length - MAX_SUPPLY_LINES} (peça uma obra, um insumo, uma situação ou "dias").`);
  return out;
}

/** Foco `contratacao`: o detalhe de cada contratação que casa com o insumo (todas as situações e tipos). */
function contractDetail(ofWorks: readonly SupplyRow[], query: SupplyQuery, response: Portfolio): string[] {
  if (!query.insumo) return ['Diga o insumo (e, de preferência, a obra) para o detalhe da contratação: "insumo" com o nome ou parte dele.'];
  const insumo = query.insumo;
  const kinds = kindsOf(query.tipo) ?? [...SUPPLY_KINDS];
  const found = ofWorks.filter(r => kinds.includes(r.kind) && matches(r, insumo));
  if (!found.length)
    return [
      `Nenhuma contratação de "${insumo}" nesse recorte (o insumo pode não estar cadastrado ou não ser levado por nenhuma atividade da obra).`,
    ];
  if (found.length > MAX_SUPPLY_DETAILS) {
    const out = [`${plural(found.length, 'contratação casa', 'contratações casam')} com "${insumo}": diga a obra ou o insumo exato.`];
    for (const row of found.slice(0, MAX_SUPPLY_LINES)) out.push(supplyLine(row));
    if (found.length > MAX_SUPPLY_LINES) out.push(`e mais ${found.length - MAX_SUPPLY_LINES}.`);
    return out;
  }
  const out: string[] = [];
  for (const row of found) {
    out.push(
      '',
      `${oneLine(row.itemName)} (${SUPPLY_KIND_LABELS[row.kind]}) · ${row.workName}${row.workCode ? ` (${row.workCode})` : ''}${row.front ? ` · frente ${row.front}` : ''}`,
    );
    out.push(`Situação: ${supplySituationText(row)}.`);
    if (row.hasDate) {
      out.push(
        `Necessidade em obra: ${dmy(row.need!)} (início do primeiro bloco)${row.end ? ` · fim do consumo ${dmy(row.end)}` : ''}.`,
        `Antecedência: ${row.leadDays} dias úteis = fluxo interno ${row.internalDays} + fornecedor ${row.supplierDays}${row.supplierConfirmed ? '' : ' (prazo do fornecedor a confirmar)'}${row.leadFromWork ? ', lead time próprio desta obra' : ''}${row.source ? ` · fonte: ${oneLine(row.source)}` : ''}.`,
        `Começar até: ${dmy(row.start!)} (${supplyDaysText(row.daysToStart ?? 0)}). Etapas: ${(row.milestones ?? [])
          .map(m => `${INTERNAL_STEP_LABELS[m.step]} ${dmy(m.from)} a ${dmy(m.to)} (${m.days} d.u.)`)
          .join('; ')}. Assinatura: ${dmy(row.signature!)}; fornecedor da assinatura até a necessidade.`,
      );
    }
    const contract = row.contract;
    if (contract) {
      const who = response.people[contract.updatedBy];
      out.push(
        `Registrado: ${supplyStepText(row)}${row.stepDue ? ` · fim previsto da etapa ${dmy(row.stepDue)}` : ''} · última alteração${who ? ` por ${who}` : ''} em ${stampDate(contract.updatedAt)}.`,
      );
    } else out.push('Registrado: nada ainda (etapa Não iniciada, sem responsável nem próxima ação).');
    if (row.serviceStarted && row.situation === 'iniciado')
      out.push('Um serviço já começou (ou a necessidade já passou) sem etapa registrada: fica fora da lista até alguém registrar a etapa.');
    if (row.activities.length)
      out.push(
        `De onde vem a data: ${row.activities
          .map(
            a =>
              `${oneLine(a.activityName)}: ${a.services
                .map(s => `${oneLine(s.name)} (${plural(s.blocks, 'bloco', 'blocos')}, ${dmy(s.firstStart)} a ${dmy(s.lastFinish)})`)
                .join(', ')}`,
          )
          .join('; ')}.`,
      );
    if (row.missingActivities.length)
      out.push(
        `Falta na Linha de Balanço (atividade que leva o insumo sem serviço ou sem bloco): ${row.missingActivities.map(a => a.activityName).join(', ')}.`,
      );
    if (row.together.length)
      out.push(
        `Cotar junto: ${row.together.map(t => `${t.workName}${t.front ? ` (frente ${t.front})` : ''}, começar até ${dmy(t.start)}`).join('; ')}.`,
      );
  }
  return out;
}

/** Foco `faltas`: o que falta na Linha de Balanço de cada obra (o aviso "Faltam atividades do macrofluxo padrão"). */
function missingReport(works: readonly SupplyWorkSummary[], one: boolean): string[] {
  const out: string[] = ['Faltas na Linha de Balanço (atividades do macrofluxo padrão sem serviço ligado ou sem bloco lançado):'];
  for (const work of works) {
    const s = work.status;
    const mapping = `${s.mappedServices} de ${plural(s.totalServices, 'serviço ligado', 'serviços ligados')}${s.outsideServices ? `, ${s.outsideServices} fora do padrão` : ''}${s.unmappedServices ? `, ${s.unmappedServices} sem ligação` : ''}`;
    const head = `- ${work.name}${work.code ? ` (${work.code})` : ''}: ${s.inSchedule ? 'no cronograma' : 'fora do cronograma'} · de-para ${mapping}${s.calendarMissing ? ' · sem calendário gravado' : ''}${s.excluded.length ? ` · ${s.excluded.length} "não se aplica"` : ''}`;
    if (!s.missing.length) {
      out.push(`${head} · nenhuma atividade faltando.`);
      continue;
    }
    out.push(`${head} · ${plural(s.missing.length, 'atividade faltando', 'atividades faltando')}:`);
    const shown = one ? s.missing : s.missing.slice(0, MAX_MISSING_PER_WORK);
    for (const a of shown) {
      const items = a.items.length ? ` · sem data: ${a.items.map(i => `${i.itemName} (${SUPPLY_KIND_TAGS[i.kind]})`).join(', ')}` : '';
      out.push(
        `  ${a.code ? `${a.code} ` : ''}${a.name} (${a.stage}) · ${a.reason === 'sem_blocos' ? 'serviço ligado sem bloco' : 'sem serviço ligado'}${items}`,
      );
    }
    if (shown.length < s.missing.length) out.push(`  e mais ${s.missing.length - shown.length} (peça só esta obra).`);
  }
  out.push(
    'Resolve-se na Linha de Balanço (lançar o serviço ou os blocos; equipamento é linha própria, no local "Equipamentos") ou em Configurações › Macrofluxo padrão (ligar o serviço à atividade ou marcar "Não se aplica nesta obra").',
  );
  return out;
}

/** Foco `cotar_junto`: os insumos com contratação aberta em mais de uma obra a até 60 dias (regra 13). */
function togetherReport(ofWorks: readonly SupplyRow[], query: SupplyQuery): string[] {
  const kinds = kindsOf(query.tipo);
  let rows = filterSupplyRows(ofWorks, { ...(kinds ? { kinds } : {}) }).filter(r => r.together.length);
  if (query.insumo) {
    const insumo = query.insumo;
    rows = rows.filter(r => matches(r, insumo));
  }
  if (!rows.length) return [`Cotar junto: nenhum insumo com contratação em mais de uma obra a até ${SUPPLY_TOGETHER_DAYS} dias.`];
  const byItem = new Map<string, SupplyRow[]>();
  for (const row of rows) byItem.set(row.itemId, [...(byItem.get(row.itemId) ?? []), row]);
  const out = [`Cotar junto (o mesmo insumo em duas ou mais obras com "começar até" a até ${SUPPLY_TOGETHER_DAYS} dias um do outro):`];
  for (const list of byItem.values()) {
    const first = list[0];
    const entries = new Map<string, string>();
    for (const r of list) {
      entries.set(
        r.key,
        `${workLabel(r)} ${dmy(r.start!)}${r.front ? ` (frente ${r.front})` : ''} · ${SUPPLY_SITUATION_LABELS[r.situation]}`,
      );
      for (const t of r.together)
        if (!list.some(x => x.workId === t.workId && x.front === t.front))
          entries.set(`${t.workId}|${t.front}`, `${workLabel(t)} ${dmy(t.start)}${t.front ? ` (frente ${t.front})` : ''}`);
    }
    out.push(`- ${oneLine(first.itemName)} (${SUPPLY_KIND_TAGS[first.kind]}): ${[...entries.values()].join('; ')}`);
  }
  return out;
}
