import type { Activity, PlanningData, Restriction, User } from '../../domain/entities';
import { nameKey, type AgentBriefing } from '../../domain/agent-briefing';
import type { TerminalityData } from '../../domain/terminality';
import type { SafetyData } from '../../domain/safety';
import type { StockRead } from '../../domain/stock';
import type { FvsRead, FvsRequest } from '../../domain/fvs';
import { ncScheduleOf } from '../../domain/fvs-ncs';
import { workWeekOne } from '../../domain/fvs-ncs-week';
import {
  closedMeasurements,
  delayDays,
  isLate,
  lobSpan,
  measuredPercents,
  openMeasurement,
  physicalProgress,
  plannedPercent,
  plannedProgress,
  type LobActivity,
  type LobCalendar,
  type LobData,
  type LobMeasurementItem,
} from '../../domain/lob';
import { lobDurations, lobDurationsText, lobMilestoneReportLines } from '../../domain/lob-agent-summary';
import {
  formatIdp,
  IDP_CURRENT_HINT,
  IDP_CURRENT_LABEL,
  IDP_TONE_LABEL,
  idpTone,
  lobPerformance,
  outsideIdpText,
  plannedPercents,
  servicePerformance,
  weightingLabel,
  type LobPerformance,
} from '../../domain/lob-performance';
import { leadTimeDeadline } from '../../domain/rules';
import { addDays, startOfWeek } from '../../domain/validation';
import { weekNumberFrom } from '../../domain/week-numbering';
import { bucketKey, bucketLabel, isBucketKey, type PeriodGrouping, type PeriodSelection } from '../../modules/dashboard/period';
import { boardStatusLabels, formatTimestamp, releaseLabels, statusLabels, wagonLabel } from '../../shared/format';
import { AGENT_TOOL_SPECS, runAgentTool, runAgentToolAsync, type AgentToolSpec, type ToolContext, type ToolOutcome } from './agent-tools';
import {
  SAFETY_TOOL_SPEC,
  safetyReport,
  STOCK_TOOL_SPEC,
  stockModuleReport,
  TERMINALITY_TOOL_SPEC,
  terminalityReport,
  type ModuleReportEntry,
  type StockEntriesState,
  type StockReportData,
} from './agent-module-reports';
import { FVS_TOOL_SPEC, fvsReport, parseFvsInput, type FvsNcPlanning } from './agent-fvs-report';
import { parsePresenceInput, PRESENCE_TOOL_SPEC, presenceReport, type PresenceInput, type PresenceRead } from './agent-presence-report';
import { COST_TOOL_SPEC, costReport, type CostRead } from './agent-cost-report';
import { DAILY_TOOL_SPEC, dailyReport, type DailyRead } from './agent-daily-report';
import { parseSupplyInput, SUPPLY_TOOL_SPEC, supplyReport } from './agent-supply-report';
import type { SupplyPortfolioResponse } from '../../domain/supply';
import type { LobHistoryItem } from './lob-history';
import { selectWorkPlanning, type Planning } from './get-planning';

/** Ferramentas da Claudia geral (08/11/2026, aprovada pelo usuário): a janela flutuante do admin, em qualquer
 * tela, conversa sobre QUALQUER obra e QUALQUER módulo e compara obras. Este arquivo é a despachante: recebe o
 * nome da ferramenta, descobre a obra (parâmetro `obra` ou a obra da tela em que a pessoa está), pede os dados
 * ao carregador do servidor (`AgentDataLoader`, preguiçoso e memorizado por requisição) e devolve texto.
 *
 * Decisões de 08/11/2026:
 * - As sete ferramentas da Claudia de uma obra (`agent-tools.ts`) entram com o mesmo nome e o mesmo esquema,
 *   mais `obra`; o texto volta prefixado com a obra ("Obra Mozine (MZN). …") para o modelo nunca misturar
 *   obras, e a proposta leva `workId`/`workName` para o cartão dizer de que obra é. O modelo continua sem
 *   gravar nada: as ferramentas de edição devolvem propostas que a tela aplica.
 * - Acesso: a Claudia geral é só do admin, e o carregador já recorta as obras e os dados; aqui não se
 *   confere módulo liberado. Os `levels` que vêm em `workContext` seguem valendo nas ferramentas antigas.
 * - Todo resultado (menos o do manual, que tem limite próprio) é cortado em `MAX_RESULT_CHARS`, com aviso.
 *   Nada sai desta função como exceção: obra desconhecida, entrada inválida ou falha do carregador viram
 *   `{ error: true }` com explicação em português.
 * - `workIds` diz quais obras a chamada leu, para atribuir o custo: a obra cujos dados foram carregados (mesmo
 *   que a ferramenta antiga recuse a entrada depois), vazio no manual, na lista e quando a leitura falha.
 *   `consulted` (o selo cinza sob a resposta) só sai quando a chamada deu certo. */

// ─── Contrato ───────────────────────────────────────────────────────────────────

export interface AgentWorkRef {
  id: string;
  name: string;
  code: string;
  active: boolean;
}
export interface WorkSettingsInfo {
  weekOne?: string;
  place?: string;
}
/** Implementado no servidor (preguiçoso, memorizado por requisição). */
export interface AgentDataLoader {
  /** O mesmo ToolContext da Claudia de uma obra (planejamento recortado, plano de longo prazo, semana 1, níveis, autor, newId). */
  workContext(workId: string): Promise<ToolContext>;
  /** Dossiê determinístico da obra (`buildBriefing`), com os achados do radar. */
  briefing(workId: string): Promise<AgentBriefing>;
  /** Saída de `getPlanning()` recortada para a obra (vagões com status, takt vencido e avanço). */
  planning(workId: string): Promise<Planning>;
  /** null = módulo indisponível (migração não aplicada). */
  terminality(workId: string): Promise<TerminalityData | null>;
  safety(workId: string): Promise<SafetyData | null>;
  lob(workId: string): Promise<LobData | null>;
  /** Estoque da obra (aba 3.5, 30/11/2026); null = indisponível (migração 0061 ou 0062 não aplicada) ou módulo não liberado à
   * pessoa. Opcional: sem ele (carregadores de teste e do smoke), `consultar_estoque` responde que não está disponível. */
  stock?: (workId: string) => Promise<StockRead | null>;
  /** Entradas de nota da obra (aba 3.5, 07/12/2026), gravadas no Obra 360, dos últimos 90 dias; null = módulo Estoque
   * não liberado à pessoa; `{ status: 'unavailable' }` = migração 0069 não aplicada. Opcional: sem ele (carregadores
   * de teste e do smoke), `consultar_estoque` sai sem a linha das entradas de nota. */
  stockEntries?: (workId: string) => Promise<StockEntriesState | null>;
  /** FVS da obra (01/12/2026), o sistema de fichas de verificação à parte, lido pela consulta do Thiago com a chave do
   * servidor. Os estados sem dado (chave ausente, obra sem correspondente, FVS fora) voltam como `FvsRead`, não como
   * exceção. Opcional: sem ele (carregadores de teste e do smoke), `consultar_fvs` responde que não está disponível. */
  fvs?: (workId: string, request: FvsRequest) => Promise<FvsRead>;
  /** Lista de presença do Histograma 3.2 (03/12/2026) no período, com as contas dos dashboards; null = indisponível
   * (migração 0066 não aplicada) ou histograma não liberado à pessoa. Opcional: sem ele (carregadores de teste e do
   * smoke), `consultar_lista_presenca` responde que não está disponível. */
  presence?: (workId: string, period: PresenceInput) => Promise<PresenceRead | null>;
  /** Controle de custos da aba 2.1 (19/12/2026), a mesma montagem da tela (Linha de Balanço atual + última leitura do
   * Sienge + fotos); null = indisponível (migração 0081 não aplicada) ou módulo `custos` não liberado à pessoa naquela
   * obra. Opcional: sem ele (carregadores de teste e do smoke), `consultar_custos` responde que não está disponível. */
  costControl?: (workId: string) => Promise<CostRead | null>;
  /** Diário de Obra (aba 3.4, 20/12/2026) como o lembrete das 10h e das 15h o vê: responsáveis, ligação com o Sienge,
   * calendário da obra e os diários de hoje e dos 7 dias antes; null = indisponível (migração 0059 não aplicada) ou
   * Diário de Obra não liberado à pessoa. Opcional: sem ele (carregadores de teste e do smoke), `consultar_diario`
   * responde que não está disponível e `consultar_configuracoes_obra` sai sem a linha dos responsáveis. */
  daily?: (workId: string) => Promise<DailyRead | null>;
  /** As `limit` alterações mais recentes da Linha de Balanço (25/11/2026), da mais nova para a mais antiga; null =
   * histórico indisponível. Opcional: sem ele (carregadores de teste e do smoke), `consultar_lob` não traz o histórico. */
  lobHistory?: (workId: string, limit: number) => Promise<LobHistoryItem[] | null>;
  /** Cronograma de suprimentos de todas as obras liberadas à pessoa (15/12/2026, substitui a central de compras de
   * 09/12), a mesma leitura da aba Suprimentos do Dashboard geral (`readSupplyPortfolio`); null = módulo Suprimentos
   * (chave `compras`) não liberado à pessoa; `available: false` = migração 0078 não aplicada. Opcional: sem ele
   * (carregadores de teste e do smoke), `consultar_suprimentos` responde que não está disponível. */
  supply?: () => Promise<SupplyPortfolioResponse | null>;
  workSettings(workId: string): Promise<WorkSettingsInfo>;
  /** Comparação entre obras (os mesmos números do Dashboard geral) já em texto compacto, uma linha por obra. */
  portfolio(selection: PeriodSelection, workIds: string[]): Promise<string>;
}
export interface GlobalToolContext {
  /** Obras que a pessoa pode abrir (profile.workIds), ativas e inativas. */
  works: AgentWorkRef[];
  /** Obra da tela em que a pessoa está, se houver. */
  contextWorkId?: string;
  /** AAAA-MM-DD, São Paulo. */
  today: string;
  actor: { id: string; role: User['role'] };
  loader: AgentDataLoader;
  newId: () => string;
  /** Opcional: recebe as falhas do carregador (para a rota registrar); a pessoa só vê a mensagem em português. */
  onError?: (cause: unknown, info: { tool: string; workId?: string }) => void;
}
export interface GlobalToolOutcome extends ToolOutcome {
  /** Selo curto mostrado em cinza sob a resposta: "Terminalidade · Mozine", "Panorama das obras", "Manual do sistema". */
  consulted?: string;
  /** Obras que esta chamada leu (para atribuir o custo). Vazio no manual e na lista. */
  workIds: string[];
}

// ─── Limites e textos ───────────────────────────────────────────────────────────

export const MAX_RESULT_CHARS = 12_000;
/** Quantas semanas o panorama compara quando o modelo não diz o período. */
export const PANORAMA_DEFAULT_WEEKS = 4;
const MAX_WAGONS = 150;
const MAX_ITEMS = 40;
const MAX_LATE_BLOCKS = 15;
const MAX_RELEASES = 5;
const MAX_TEAMS = 200;
/** Quantas alterações do histórico da Linha de Balanço `consultar_lob` traz (25/11/2026). */
export const LOB_HISTORY_ITEMS = 10;
/** Desde quando o histórico guarda o autor (antes disso o sistema não registrava quem alterou). */
const LOB_HISTORY_SINCE = '25/11/2026';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (value: string) => DATE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
const dm = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;
const dmy = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;
const pct = (n: number) => `${Math.round(n)}%`;
const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const cut = (value: string, max = 120) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);
const text = (value: unknown) =>
  typeof value === 'string' ? value.trim() : typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const withoutObra = (args: Record<string, unknown>) => Object.fromEntries(Object.entries(args).filter(([key]) => key !== 'obra'));

/** Corta o texto no limite, numa quebra de linha quando dá, com o aviso no fim. */
export function capResult(value: string, max = MAX_RESULT_CHARS): string {
  if (value.length <= max) return value;
  const note = `\n(lista cortada no limite de ${thousands(max)} caracteres: peça um filtro, um período menor ou uma obra por vez.)`;
  const room = Math.max(0, max - note.length);
  const lineBreak = value.lastIndexOf('\n', room);
  return `${value.slice(0, lineBreak > room / 2 ? lineBreak : room)}${note}`;
}

/** "Mozine (MZN)", "Tauá (TAU, inativa)". */
const workTitle = (work: AgentWorkRef) => {
  const tags = [work.code, work.active ? '' : 'inativa'].filter(Boolean);
  return `${work.name}${tags.length ? ` (${tags.join(', ')})` : ''}`;
};
const workPrefix = (work: AgentWorkRef) => `Obra ${workTitle(work)}.`;

const failure = (result: string): GlobalToolOutcome => ({ result, error: true, workIds: [] });
const readFailure = (what: string, work: AgentWorkRef) =>
  failure(`Não foi possível ler ${what} da obra ${work.name} agora. Tente de novo em instantes.`);

/** Chama o carregador sem deixar exceção escapar (nem a síncrona). */
async function attempt<T>(
  load: () => Promise<T>,
  ctx: GlobalToolContext,
  tool: string,
  workId?: string,
): Promise<{ ok: true; value: T } | { ok: false }> {
  try {
    return { ok: true, value: await load() };
  } catch (cause) {
    ctx.onError?.(cause, { tool, ...(workId ? { workId } : {}) });
    return { ok: false };
  }
}

// ─── Obras ──────────────────────────────────────────────────────────────────────

/** Lista compacta para o prompt do sistema, uma linha por obra: "MZN | Mozine | ativa". */
export function worksListText(works: AgentWorkRef[]): string {
  return works.map(w => `${w.code || '-'} | ${w.name} | ${w.active ? 'ativa' : 'inativa'}`).join('\n');
}
const availableWorks = (works: AgentWorkRef[]) =>
  works.length ? `Obras disponíveis (sigla | nome | situação):\n${worksListText(works)}` : 'A pessoa não tem nenhuma obra liberada.';
const ambiguous = (raw: string, works: AgentWorkRef[]) => ({
  error: `"${raw}" casa com mais de uma obra: ${works.map(workTitle).join('; ')}. Pergunte qual, ou use a sigla.`,
});

/** A obra pedida: id, sigla ou nome, sem acento nem caixa (`nameKey`); trecho do nome que case com uma obra só
 * também vale, e o nome ou a sigla citados dentro de uma frase ("obra Mozine", "MZN · Mozine") também. Vazio =
 * a obra da tela. Ambíguo, não achado ou vazio fora de uma obra = erro com a lista das obras. */
export function resolveWork(value: unknown, ctx: GlobalToolContext): { work: AgentWorkRef } | { error: string } {
  const raw = text(value);
  if (!raw) {
    const current = ctx.contextWorkId ? ctx.works.find(w => w.id === ctx.contextWorkId) : undefined;
    if (current) return { work: current };
    return { error: `Diga de qual obra: a pessoa não está na tela de uma obra. ${availableWorks(ctx.works)}` };
  }
  const byId = ctx.works.find(w => w.id === raw);
  if (byId) return { work: byId };
  const key = nameKey(raw);
  const exact = ctx.works.filter(w => (w.code && nameKey(w.code) === key) || nameKey(w.name) === key);
  if (exact.length === 1) return { work: exact[0] };
  if (exact.length > 1) return ambiguous(raw, exact);
  const partial = key.length >= 3 ? ctx.works.filter(w => nameKey(w.name).includes(key)) : [];
  if (partial.length === 1) return { work: partial[0] };
  if (partial.length > 1) return ambiguous(raw, partial);
  // O nome (com quatro letras ou mais) ou a sigla (como palavra) dentro do texto; entre nomes contidos um no
  // outro ("Brizz" e "Brizz Sul" em "obra Brizz Sul"), vence o mais longo.
  const words = new Set(key.split(/[^a-z0-9]+/).filter(Boolean));
  const contained = ctx.works
    .map(w => ({ w, name: nameKey(w.name) }))
    .filter(({ w, name }) => (name.length >= 4 && key.includes(name)) || (!!w.code && words.has(nameKey(w.code))))
    .sort((a, b) => b.name.length - a.name.length);
  if (contained.length === 1) return { work: contained[0].w };
  if (contained.length > 1) {
    const [first, second] = contained;
    if (key.includes(first.name) && first.name.length > second.name.length && first.name.includes(second.name)) return { work: first.w };
    return ambiguous(
      raw,
      contained.map(c => c.w),
    );
  }
  return { error: `Obra "${raw}" não encontrada entre as obras que a pessoa pode abrir. ${availableWorks(ctx.works)}` };
}

const ALL_WORKS = new Set(['todas', 'todas as obras', 'todas obras', 'todos', 'tudo', '*']);
const isAllWorks = (value: unknown) => ALL_WORKS.has(nameKey(text(value)));

// ─── Especificações ─────────────────────────────────────────────────────────────

const OBRA_INPUT = { type: 'string', description: 'Nome, sigla ou id da obra. Sem ela, vale a obra da tela em que a pessoa está.' };
const WORK_TOOLS = [
  'listar_semana',
  'listar_tarefas_mes',
  'listar_servicos_macro',
  'propor_levar',
  'propor_criar_linhas',
  'propor_apontar',
  'listar_restricoes',
  'propor_restricoes',
];
/** O módulo de cada ferramenta antiga, para o selo "Curto prazo · Mozine". */
const WORK_TOOL_AREA: Record<string, string> = {
  listar_semana: 'Curto prazo',
  listar_tarefas_mes: 'Médio prazo',
  listar_servicos_macro: 'Longo prazo',
  propor_levar: 'Curto prazo',
  propor_criar_linhas: 'Curto prazo',
  propor_apontar: 'Curto prazo',
  listar_restricoes: 'Quadro de Restrições',
  propor_restricoes: 'Quadro de Restrições',
};
/** Desde 01/12/2026 `listar_servicos_macro` lê a Linha de Balanço (a lista de serviços, com datas) e o plano do
 * Planejador; o detalhe da Linha de Balanço (IDP, atrasos, medições, histórico) continua em `consultar_lob`. A frase
 * diz ao modelo qual das duas chamar. */
const MACRO_NOTE =
  ' Para o IDP, os blocos atrasados com o motivo, as medições e o histórico de alterações da Linha de Balanço, use consultar_lob.';

function withObra(spec: AgentToolSpec): AgentToolSpec {
  const properties = asRecord(spec.input_schema.properties);
  return {
    ...spec,
    description: spec.name === 'listar_servicos_macro' ? `${spec.description}${MACRO_NOTE}` : spec.description,
    input_schema: { ...spec.input_schema, properties: { obra: OBRA_INPUT, ...properties } },
  };
}

const SCALES = ['semana', 'mes', 'trimestre', 'ano', 'personalizado'] as const;
const VAGOES_FILTERS = ['em_producao', 'atrasados', 'todos'] as const;

/** O "até 3 obras" da descrição é o `DETAIL_MAX_WORKS` de `portfolio-text.ts` (um teste confere os dois). */
const PANORAMA_SPEC: AgentToolSpec = {
  name: 'panorama_obras',
  description: `Compara as obras lado a lado, uma linha por obra, com os mesmos números do Dashboard geral: PPC do curto prazo e posição entre as obras, avanço físico medido × previsto do longo prazo, vagões (takt e restrições vencidas), plano do mês, terminalidade e segurança do trabalho; e os quadros de controles: Linha de Balanço (IDP e, desde 02/12/2026, a duração da linha de base e a do planejamento, em meses; desde 12/12/2026, também o IDP sobre o previsto, real ÷ previsto pelo cronograma atual, ao lado do IDP da linha de base, que segue sendo o principal; desde 22/12/2026, a obra sem linha de base manual não tem IDP e sai "IDP — (sem linha de base)") e legalização, Quadro de Restrições (cards em aberto e vencidos), histograma de mão de obra (efetivo médio, dias lançados no período e a data do último lançamento), controle de produtividade (dias lançados, produção medida e a data do último lançamento) e checklist de equipamentos (vencidos hoje e não conformidades). Desde 01/12/2026 traz também os pilares Prazo · Custo · Qualidade · SST de cada obra, o Diário de Obra (diários enviados ao Sienge, rascunhos, dias com diário, clima, ocorrências, equipamentos, fotos e, desde 14/12/2026, a mão de obra como foi ao Sienge nos diários enviados: na lista × no Sienge, no coringa e de fora, em pessoas·dia, com as empresas de fora e no coringa, e as empresas sem ligação com o Sienge de cada obra hoje; desde 20/12/2026, os responsáveis pelo lembrete do diário das 10h e das 15h de cada obra, com "sem responsável" na obra ligada ao Sienge em que ninguém recebe o lembrete, e as obras sem responsável somando as obras; o diário de hoje e os dias sem envio saem por consultar_diario), o custo (orçamento carregado, % apropriado aos pacotes, valor agregado × planejado; reais só para quem não é do papel consulta) e as listas inteiras somando as obras: empresas e funções do histograma, serviços medidos, empreiteiros e serviços a medir da produtividade. É a única ferramenta que lê histograma, produtividade, Diário de Obra, custo, checklist de equipamentos e legalização: use-a também para uma obra só (passe-a em "obras"). Desde 03/12/2026, também a lista de presença do histograma (listas copiadas, dias com lista, presentes, marcas ✅ ⭕ ❌ 🟡, quem trabalhou bloqueado, marcas à mão, listas do grupo e e-mails à SST) de cada obra e somando as obras; os nomes e as listas inteiras saem por consultar_lista_presenca. Desde 10/12/2026, o curto prazo traz também as NCs da FVS programadas no período (linhas levadas pelo painel "NCs da FVS", com Sim e Não) e os empreiteiros ligados ao Hub de cada obra (empresas do cadastro de equipes ligadas ao portal, "N de M"). Desde 19/12/2026, o controle de custos da aba 2.1 (orçado, realizado até a data de corte, comprometido, saldo do comprometido (comprometido − realizado até a leitura; "—" quando dá zero ou menos; a soma das obras faz a conta com a própria soma), tendência, desvio, IDC, data de corte, dia da foto e, desde a V1.40.1, quantos itens do orçamento estão acima do orçado; a foto de antes da V1.40.1 não tem essa contagem), da última foto semanal de cada obra até o fim do período, só nas obras em que a pessoa tem a aba 2.1, e a soma das obras; os pacotes, a regra da tendência, os avisos e as linhas do orçamento saem por consultar_custos. Com até 3 obras, cada uma sai com o detalhe: as empresas com mais homens-dia no histograma, os serviços medidos da produtividade, os equipamentos com checklist vencido hoje, os cards do Quadro de Restrições por coluna, por responsável e por etiqueta (MAT, MO, SST, Método) e a entrega contratual × prevista da legalização. Use para perguntas que cruzam obras ("qual obra está pior", "como foram as obras em outubro", "quando cada obra lançou o histograma pela última vez"). Sem escala, vale o personalizado com as ${PANORAMA_DEFAULT_WEEKS} últimas semanas: da segunda-feira de ${PANORAMA_DEFAULT_WEEKS - 1} semanas atrás até hoje.`,
  input_schema: {
    type: 'object',
    properties: {
      escala: {
        type: 'string',
        enum: [...SCALES],
        description: `semana, mes, trimestre, ano ou personalizado (padrão, com as ${PANORAMA_DEFAULT_WEEKS} últimas semanas).`,
      },
      chave: {
        type: 'string',
        description:
          'Período nas escalas fixas: semana = uma data AAAA-MM-DD dentro dela; mes = "AAAA-MM" (ex.: "2026-10"); trimestre = "AAAA-T1" a "AAAA-T4" (ex.: "2026-T4"); ano = "AAAA". Sem ela, o período mais recente da escala.',
      },
      de: {
        type: 'string',
        description: `Início do personalizado, AAAA-MM-DD (recua para a segunda-feira). Padrão: a segunda-feira de ${PANORAMA_DEFAULT_WEEKS - 1} semanas atrás.`,
      },
      ate: { type: 'string', description: 'Fim do personalizado, AAAA-MM-DD (vai até o sábado da semana). Padrão: hoje.' },
      obras: {
        type: 'array',
        items: { type: 'string' },
        description: 'Nomes, siglas ou ids das obras a comparar. Sem ela, todas as obras que a pessoa pode abrir.',
      },
    },
    additionalProperties: false,
  },
};

const RESUMO_SPEC: AgentToolSpec = {
  name: 'resumo_obra',
  description:
    'Dossiê de uma obra montado pelo sistema: longo prazo (plano macro e vagões), médio prazo (plano do mês) e curto prazo (planilha semanal com PPC e causas), com os achados do radar (alertas, pontos de atenção e o que vai bem). Use para "como está a obra X" e antes de comparar duas obras em detalhe.',
  input_schema: { type: 'object', properties: { obra: OBRA_INPUT }, additionalProperties: false },
};

const VAGOES_SPEC: AgentToolSpec = {
  name: 'consultar_vagoes',
  description:
    'Vagões da obra (Planejamento de vagão, que abre por um botão dentro da aba 1.1) por sequência: número, status (terminal, em produção, com restrição, não iniciado), datas previstas, início real, avanço ponderado e takt vencido; mais as restrições abertas (limite, o que bloqueiam, coluna do quadro, responsável), as pendências abertas, as dívidas de terminalidade e as liberações recentes. Filtro: em_producao (em produção, inclusive os com restrição que já começaram), atrasados (takt vencido) ou todos (padrão). Restrições e pendências listadas são as dos vagões do filtro.',
  input_schema: {
    type: 'object',
    properties: { obra: OBRA_INPUT, filtro: { type: 'string', enum: [...VAGOES_FILTERS] } },
    additionalProperties: false,
  },
};

const LOB_SPEC: AgentToolSpec = {
  name: 'consultar_lob',
  description:
    'Linha de Balanço da obra (aba 1.1, visão padrão "Linha de Balanço": blocos por serviço × local, medidos em rodadas): a duração da linha de base (a mesma do IDP) e a do planejamento atual, em meses corridos, como os cartões da aba; avanço físico medido × previsto para hoje da obra e de cada serviço, o esperado para hoje pela linha de base (a mesma do IDP), o IDP (índice de desempenho de prazo = % físico real ÷ % físico planejado pela linha de base na última medição fechada; a linha de base é a de referência, travada com cadeado em "Linhas de base" desde 16/12/2026, ou, sem ela, a manual mais recente; desde 22/12/2026, a obra sem linha de base manual não tem IDP; 1,00 ou mais em dia, 0,90 a 0,99 atenção, abaixo de 0,90 atrasado) da obra e de cada serviço, e o IDP sobre o previsto da obra (o mesmo real ÷ o previsto pelo cronograma atual na mesma data; o principal é o da linha de base), blocos atrasados com o atraso em dias úteis e o motivo informado na medição, e a última medição fechada. Desde 16/12/2026, também os marcos (blocos de duração zero, num local ou na "Obra inteira"; não pesam no avanço nem no IDP): dia, nome, local, prazo e situação (cumprido em dd/mm, dentro do prazo, N d.u. além do prazo, atrasado, sem prazo), os em aberto primeiro; e, quando alguma ligação não é TI (término → início), a contagem por tipo (II início → início, TT término → término, IT início → término) e essas ligações com a espera ("II+4"). Avanço, previsto e IDP vêm no mesmo peso, dito no texto: desde 22/12/2026, pelo valor orçado do serviço (peso por custo) sempre que a obra tem orçamento apropriado a algum pacote com blocos, e pela duração só na obra sem orçamento apropriado; no peso por custo, o pacote sem orçamento próprio pesa só a parte do custo indireto (o texto diz quantos são) e, desde 15/12/2026, o custo indireto (itens do orçamento sem pacote) entra em partes iguais entre os pacotes com blocos (valores em reais não saem desta ferramenta). Repartir um item entre vários pacotes se faz na tela, botão "Ratear" da visão Custos. Traz também as 10 alterações mais recentes do histórico da Linha de Balanço: quem alterou, o que mudou, quando e quantos blocos (o histórico conta desde 25/11/2026; medições não entram, e custos aparecem só como contagem). Lê sempre o cronograma oficial: os cenários (cópias para simular, seletor "Cronograma" da aba) não entram em nenhum número. Só lê: mover o pacote, editar o pacote ou mudar datas não se faz pelo chat; oriente a pessoa a usar a tela (chave "Arrastar: Pacote | Bloco" e botão "Editar o pacote"). Para a lista de serviços com início, fim e local do primeiro bloco (a que dá o nome exato para ligar uma restrição) e para o plano do Planejador (serviço por pavimentos), use listar_servicos_macro.',
  input_schema: { type: 'object', properties: { obra: OBRA_INPUT }, additionalProperties: false },
};

const CONFIG_SPEC: AgentToolSpec = {
  name: 'consultar_configuracoes_obra',
  description:
    'Configurações da obra: se está ativa, a semana 1 e o número da semana atual, o local (cidade/endereço), as equipes cadastradas (empresa · equipe e capacidade), os locais da obra, na ordem de baixo para cima, e, desde 20/12/2026, os responsáveis pelo Diário de Obra (quem recebe o lembrete das 10h e das 15h; o diário de hoje e os dias sem envio saem por consultar_diario).',
  input_schema: { type: 'object', properties: { obra: OBRA_INPUT }, additionalProperties: false },
};

export const GLOBAL_TOOL_SPECS: AgentToolSpec[] = [
  ...AGENT_TOOL_SPECS.map(spec => (WORK_TOOLS.includes(spec.name) ? withObra(spec) : spec)),
  PANORAMA_SPEC,
  RESUMO_SPEC,
  VAGOES_SPEC,
  LOB_SPEC,
  CONFIG_SPEC,
  TERMINALITY_TOOL_SPEC,
  SAFETY_TOOL_SPEC,
  STOCK_TOOL_SPEC,
  FVS_TOOL_SPEC,
  PRESENCE_TOOL_SPEC,
  // Controle de custos (aba 2.1, 19/12/2026): o mesmo dado da tela 2.1, só para quem tem o módulo `custos`.
  COST_TOOL_SPEC,
  // Diário de Obra (aba 3.4, 20/12/2026): responsáveis pelo lembrete e o diário de hoje, como o e-mail das 10h e das 15h.
  DAILY_TOOL_SPEC,
  // Cronograma de suprimentos (15/12/2026, no lugar da central de compras de 09/12): o dado da aba Suprimentos do
  // Dashboard geral.
  SUPPLY_TOOL_SPEC,
];

// ─── Ferramentas antigas, por obra ──────────────────────────────────────────────

async function runWorkTool(name: string, args: Record<string, unknown>, ctx: GlobalToolContext): Promise<GlobalToolOutcome> {
  const resolved = resolveWork(args.obra, ctx);
  if ('error' in resolved) return failure(resolved.error);
  const { work } = resolved;
  const loaded = await attempt(() => ctx.loader.workContext(work.id), ctx, name, work.id);
  if (!loaded.ok) return readFailure('o planejamento', work);
  const outcome = await runAgentToolAsync(name, withoutObra(args), loaded.value);
  const result = `${workPrefix(work)} ${outcome.result}`;
  if (outcome.error) return { result, error: true, workIds: [work.id] };
  return {
    result,
    ...(outcome.proposal ? { proposal: { ...outcome.proposal, workId: work.id, workName: work.name } } : {}),
    consulted: `${WORK_TOOL_AREA[name]} · ${work.name}`,
    workIds: [work.id],
  };
}

/** O manual não lê obra nenhuma: o contexto vai vazio só para cumprir a assinatura de `runAgentTool`. */
const emptyPlanning = (): PlanningData => ({
  works: [],
  locations: [],
  sequences: [],
  wagons: [],
  activities: [],
  criteria: [],
  pendingItems: [],
  restrictions: [],
  releases: [],
  debts: [],
  teams: [],
  progressEntries: [],
  commitments: [],
  baselines: [],
  dependencies: [],
  plans: [],
  planTasks: [],
  planDependencies: [],
  ifcModels: [],
  ifcVersions: [],
  linkRules: [],
  users: [],
  history: [],
});
function consultManual(args: Record<string, unknown>, ctx: GlobalToolContext): GlobalToolOutcome {
  const outcome = runAgentTool('consultar_manual', args, {
    data: emptyPlanning(),
    workId: '',
    today: ctx.today,
    actor: ctx.actor,
    levels: [],
    newId: ctx.newId,
  });
  return outcome.error
    ? { result: outcome.result, error: true, workIds: [] }
    : { result: outcome.result, consulted: 'Manual do sistema', workIds: [] };
}

// ─── Panorama das obras ─────────────────────────────────────────────────────────

/** Sem período pedido: o personalizado das `PANORAMA_DEFAULT_WEEKS` últimas semanas, da segunda-feira de três
 * semanas atrás até hoje (08/11/2026: um mês corrido sem esperar o mês fechar). */
export function defaultPanoramaSelection(today: string): PeriodSelection {
  return { scale: 'personalizado', from: addDays(startOfWeek(today), -7 * (PANORAMA_DEFAULT_WEEKS - 1)), to: today };
}
const KEY_FORMAT: Record<PeriodGrouping, string> = {
  semana: 'use uma data AAAA-MM-DD dentro da semana',
  mes: 'use "AAAA-MM", como "2026-10"',
  trimestre: 'use "AAAA-T1" a "AAAA-T4", como "2026-T4"',
  ano: 'use "AAAA", como "2026"',
};
const LATEST: Record<PeriodGrouping, string> = {
  semana: 'semana mais recente',
  mes: 'mês mais recente',
  trimestre: 'trimestre mais recente',
  ano: 'ano mais recente',
};

/** A escala e o período pedidos viram a seleção do Dashboard geral, com um rótulo para o modelo. */
export function panoramaSelection(
  args: Record<string, unknown>,
  today: string,
): { selection: PeriodSelection; label: string } | { error: string } {
  const scale = nameKey(text(args.escala)) || 'personalizado';
  if (!(SCALES as readonly string[]).includes(scale))
    return { error: `Escala "${text(args.escala)}" inválida: use semana, mes, trimestre, ano ou personalizado.` };
  if (scale === 'personalizado') {
    const de = text(args.de),
      ate = text(args.ate);
    if (de && !isDate(de)) return { error: `Data inicial "${de}" inválida: use AAAA-MM-DD.` };
    if (ate && !isDate(ate)) return { error: `Data final "${ate}" inválida: use AAAA-MM-DD.` };
    if (!de && !ate) {
      const selection = defaultPanoramaSelection(today);
      return { selection, label: `as ${PANORAMA_DEFAULT_WEEKS} últimas semanas, de ${dmy(selection.from!)} a ${dmy(today)}` };
    }
    let to = ate || today;
    let from = de || addDays(startOfWeek(to), -7 * (PANORAMA_DEFAULT_WEEKS - 1));
    if (from > to) [from, to] = [to, from];
    return { selection: { scale: 'personalizado', from, to }, label: `personalizado, de ${dmy(from)} a ${dmy(to)} (semanas inteiras)` };
  }
  const grouping = scale as PeriodGrouping;
  const raw = text(args.chave);
  if (!raw) return { selection: { scale: grouping }, label: LATEST[grouping] };
  let key = grouping === 'trimestre' ? raw.toUpperCase() : raw;
  if (grouping === 'semana' && isDate(key)) key = startOfWeek(key);
  if (!isBucketKey(grouping, key)) return { error: `Período "${raw}" inválido para a escala ${grouping}: ${KEY_FORMAT[grouping]}.` };
  if (key > bucketKey(grouping, today)) return { error: `O período ${bucketLabel(grouping, key, 'long')} ainda não começou.` };
  return { selection: { scale: grouping, key }, label: bucketLabel(grouping, key, 'long') };
}

async function panorama(args: Record<string, unknown>, ctx: GlobalToolContext): Promise<GlobalToolOutcome> {
  const period = panoramaSelection(args, ctx.today);
  if ('error' in period) return failure(period.error);
  const requested = (Array.isArray(args.obras) ? args.obras : text(args.obras) ? [args.obras] : []).map(text).filter(Boolean);
  let works: AgentWorkRef[];
  if (!requested.length || requested.some(isAllWorks)) works = ctx.works;
  else {
    works = [];
    const missing: string[] = [];
    for (const value of requested) {
      const resolved = resolveWork(value, ctx);
      if ('error' in resolved) missing.push(value);
      else if (!works.includes(resolved.work)) works.push(resolved.work);
    }
    if (missing.length)
      return failure(
        `Não reconheci ${missing.length === 1 ? 'a obra' : 'as obras'} ${missing.map(m => `"${m}"`).join(', ')} (ou o nome casa com mais de uma). ${availableWorks(ctx.works)}`,
      );
  }
  if (!works.length) return failure('A pessoa não tem nenhuma obra liberada para comparar.');
  const workIds = works.map(w => w.id);
  const loaded = await attempt(() => ctx.loader.portfolio(period.selection, workIds), ctx, 'panorama_obras');
  if (!loaded.ok) return failure('Não foi possível montar o panorama das obras agora. Tente de novo em instantes.');
  return {
    result: `Panorama das obras — período: ${period.label}; ${plural(works.length, 'obra', 'obras')}.\n${loaded.value}`,
    consulted: 'Panorama das obras',
    workIds,
  };
}

// ─── Resumo da obra ─────────────────────────────────────────────────────────────

async function workSummary(args: Record<string, unknown>, ctx: GlobalToolContext): Promise<GlobalToolOutcome> {
  const resolved = resolveWork(args.obra, ctx);
  if ('error' in resolved) return failure(resolved.error);
  const { work } = resolved;
  const loaded = await attempt(() => ctx.loader.briefing(work.id), ctx, 'resumo_obra', work.id);
  if (!loaded.ok) return readFailure('o dossiê', work);
  return {
    result: `Resumo da obra ${workTitle(work)}: dossiê do sistema, com os achados do radar.\n${loaded.value.text}`,
    consulted: `Resumo · ${work.name}`,
    workIds: [work.id],
  };
}

// ─── Vagões ─────────────────────────────────────────────────────────────────────

type WorkWagon = Planning['wagons'][number];
const STATUS_ORDER = ['terminal', 'in_production', 'restricted', 'not_started'] as const;
const dateOf = (timestamp: string) => timestamp.slice(0, 10);
/** O limite que o quadro de restrições mostra: com lead time e atividade, o início previsto atual dela menos o lead
 * time; senão, a data gravada (a mesma regra do quadro de vagões do dashboard). */
const restrictionDeadline = (r: Restriction, activities: Map<string, Activity>) => {
  const activity = r.activityId ? activities.get(r.activityId) : undefined;
  return r.leadTimeDays !== undefined && activity ? leadTimeDeadline(activity.plannedStart, r.leadTimeDays) : r.dueDate;
};
const isProducing = (w: WorkWagon) => w.status === 'in_production' || (w.status === 'restricted' && (!!w.actualStart || w.progress > 0));
const taktOf = (w: WorkWagon) => (w.overdue ? 'takt vencido' : w.status === 'terminal' ? 'concluído' : 'no prazo');

/** Os vagões da obra em texto: contagem por status, uma tabela por sequência e as listas de restrições, pendências,
 * dívidas e liberações. Puro. */
export function wagonsReport(planning: Planning, work: AgentWorkRef, filter: string): string {
  const selected = selectWorkPlanning(planning, work.id);
  if (!selected) return `${workPrefix(work)} A obra não aparece no planejamento carregado: sem dados de vagões.`;
  if (!selected.wagons.length) return `${workPrefix(work)} Sem vagões gerados para esta obra.`;
  const { data, today } = planning;
  const all = selected.wagons;
  const overdue = all.filter(w => w.overdue);
  const counts = STATUS_ORDER.map(status => `${all.filter(w => w.status === status).length} ${statusLabels[status].toLowerCase()}`);
  const lines = [
    `${workPrefix(work)} Vagões: ${all.length} (${counts.join(', ')}). Takt vencido: ${overdue.length}${overdue.length ? ` (${overdue.map(w => wagonLabel(w.number)).join(', ')})` : ''}.`,
  ];
  const shown = filter === 'em_producao' ? all.filter(isProducing) : filter === 'atrasados' ? overdue : all;
  if (!shown.length) lines.push(`Nenhum vagão no filtro "${filter}".`);
  let listed = 0;
  for (const sequence of selected.sequences) {
    const wagons = shown.filter(w => w.sequenceId === sequence.id).sort((a, b) => a.number - b.number);
    if (!wagons.length || listed >= MAX_WAGONS) continue;
    const calendar = sequence.calendar === 'calendar_days' ? 'corridos' : 'úteis';
    lines.push('', `Sequência ${sequence.name} (takt ${plural(sequence.defaultTaktDays, 'dia', 'dias')} ${calendar}), filtro ${filter}:`);
    lines.push('vagão | status | previsto | início real | avanço | takt');
    for (const w of wagons.slice(0, MAX_WAGONS - listed))
      lines.push(
        `${wagonLabel(w.number)} | ${statusLabels[w.status]} | ${dm(w.plannedStart)}–${dmy(w.plannedEnd)} | ${w.actualStart ? dmy(w.actualStart) : '-'} | ${pct(w.progress)} | ${taktOf(w)}`,
      );
    listed += Math.min(wagons.length, MAX_WAGONS - listed);
  }
  if (shown.length > listed) lines.push(`(Mostrando ${listed} de ${shown.length} vagões.)`);

  const ids = new Set(shown.map(w => w.id));
  const numberOf = new Map(all.map(w => [w.id, w.number]));
  const userName = (id: string) => data.users.find(u => u.id === id)?.name ?? '-';
  const activities = new Map(data.activities.map(a => [a.id, a]));
  const restrictions = data.restrictions
    .filter(r => r.status === 'open' && ids.has(r.wagonId))
    .map(r => ({ r, deadline: restrictionDeadline(r, activities) }))
    .sort((a, b) => a.deadline.localeCompare(b.deadline));
  const late = restrictions.filter(({ deadline }) => deadline < today).length;
  lines.push('', `Restrições abertas: ${restrictions.length}${restrictions.length ? ` (${late} vencidas)` : ''}.`);
  for (const { r, deadline } of restrictions.slice(0, MAX_ITEMS)) {
    const blocks = [r.blocksExecution ? 'execução' : '', r.blocksTerminality ? 'terminalidade' : ''].filter(Boolean);
    lines.push(
      `- ${wagonLabel(numberOf.get(r.wagonId) ?? 0)} | ${cut(r.description)} | limite ${dmy(deadline)}${deadline < today ? ' (vencida)' : ''} | ${blocks.length ? `bloqueia ${blocks.join(' e ')}` : 'não bloqueia'} | ${boardStatusLabels[r.boardStatus]} | resp. ${userName(r.responsibleId)}`,
    );
  }
  if (restrictions.length > MAX_ITEMS) lines.push(`(Mostrando ${MAX_ITEMS} de ${restrictions.length} restrições.)`);

  const pending = data.pendingItems
    .filter(p => p.status === 'open' && ids.has(p.wagonId))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  lines.push('', `Pendências abertas: ${pending.length}.`);
  for (const p of pending.slice(0, MAX_ITEMS))
    lines.push(
      `- ${wagonLabel(numberOf.get(p.wagonId) ?? 0)} | ${cut(p.description)} | prazo ${dmy(p.dueDate)}${p.dueDate < today ? ' (vencido)' : ''}${p.blocksTerminality ? ' | bloqueia terminalidade' : ''} | resp. ${userName(p.responsibleId)}`,
    );
  if (pending.length > MAX_ITEMS) lines.push(`(Mostrando ${MAX_ITEMS} de ${pending.length} pendências.)`);

  const openDebts = selected.debts.filter(d => data.pendingItems.some(p => p.id === d.pendingItemId && p.status === 'open')).length;
  lines.push('', `Dívidas de terminalidade abertas (pendências aceitas em liberação, ainda abertas): ${openDebts}.`);

  const wagonIds = new Set(all.map(w => w.id));
  const releases = data.releases.filter(r => wagonIds.has(r.wagonId)).sort((a, b) => b.releasedAt.localeCompare(a.releasedAt));
  if (releases.length) {
    lines.push(`Liberações recentes (${Math.min(releases.length, MAX_RELEASES)} de ${releases.length}):`);
    for (const r of releases.slice(0, MAX_RELEASES))
      lines.push(
        `- ${dmy(dateOf(r.releasedAt))}: ${wagonLabel(numberOf.get(r.wagonId) ?? 0)}, liberação ${releaseLabels[r.type].toLowerCase()}${r.justification ? ` (${cut(r.justification, 80)})` : ''}`,
      );
  } else lines.push('Nenhuma liberação registrada.');
  return lines.join('\n');
}

async function wagonsTool(args: Record<string, unknown>, ctx: GlobalToolContext): Promise<GlobalToolOutcome> {
  const filter = text(args.filtro) || 'todos';
  if (!(VAGOES_FILTERS as readonly string[]).includes(filter))
    return failure(`Filtro "${filter}" inválido: use em_producao, atrasados ou todos.`);
  const resolved = resolveWork(args.obra, ctx);
  if ('error' in resolved) return failure(resolved.error);
  const { work } = resolved;
  const loaded = await attempt(() => ctx.loader.planning(work.id), ctx, 'consultar_vagoes', work.id);
  if (!loaded.ok) return readFailure('os vagões', work);
  return { result: wagonsReport(loaded.value, work, filter), consulted: `Vagões · ${work.name}`, workIds: [work.id] };
}

// ─── Linha de Balanço ───────────────────────────────────────────────────────────

/** O motivo do atraso que a medição fechada mais recente de cada bloco informou (sem motivo nela, nenhum). */
function delayCauses(lob: LobData, today: string): Map<string, string> {
  const byMeasurement = new Map<string, LobMeasurementItem[]>();
  for (const item of lob.items) {
    const list = byMeasurement.get(item.measurementId);
    if (list) list.push(item);
    else byMeasurement.set(item.measurementId, [item]);
  }
  const causes = new Map<string, string>();
  for (const m of closedMeasurements(lob.measurements)) {
    if (m.date > today) break;
    for (const item of byMeasurement.get(m.id) ?? []) {
      if (item.delayCause) causes.set(item.activityId, item.delayCause);
      else causes.delete(item.activityId);
    }
  }
  return causes;
}

const pct1 = (n: number) => `${n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

/** O peso do IDP numa oração, depois da conta (regras 6 e 7). Desde 22/12/2026 (regra do usuário: "os pesos vêm do valor
 * orçado do serviço; caso não tenha orçamento para a obra, vêm da duração"), o peso é o custo sempre que algum pacote com
 * blocos tem orçamento; os pacotes sem orçamento próprio pesam só a parte do indireto (zero sem indireto), e a frase diz
 * quantos são. Nunca diz valor em reais. */
export function idpWeightText(weights: LobPerformance['weights']): string {
  if (weights.fallback === 'missing') return '; a obra não tem orçamento apropriado aos pacotes com blocos, então o peso é a duração.';
  if (weights.fallback === 'zero') return '; os custos apropriados somam zero, então o peso é a duração.';
  if (weights.mode !== 'cost') return `, ${weightingLabel(weights.mode)}.`;
  const indirect = weights.indirectCost > 0;
  const head = `, ${weightingLabel(weights.mode)}${
    indirect ? ' (com o custo indireto, os itens sem pacote, em partes iguais entre os pacotes com blocos)' : ''
  }`;
  const missing = weights.missingServiceIds.length;
  if (!missing) return `${head}.`;
  const verb = missing === 1 ? 'pesa' : 'pesam';
  return `${head}; ${missing} de ${plural(weights.servicesWithBlocks.length, 'pacote', 'pacotes')} sem orçamento próprio ${
    indirect ? `${verb} só a parte do indireto` : `não ${verb} (a obra não tem custo indireto)`
  }.`;
}

/** A linha do IDP (11/11/2026, modelo "IDP na Linha de Balanço"): o número na medição fechada mais recente
 * (regra 3), a conta, a referência (regra 4) e o peso (regras 6 e 7); sem número nos casos da regra 11 e, desde
 * 22/12/2026 (regra do usuário: "IDP = % físico real ÷ % físico planejado da linha de base"), sem linha de base manual.
 * Nunca diz valor em reais. */
export function idpLine(performance: LobPerformance): string {
  const { weights, point, baseline } = performance;
  const weight = idpWeightText(weights);
  if (performance.status === 'no-baseline')
    return `IDP (desempenho de prazo): — (sem linha de base manual: o IDP compara o real com a linha de base; salve uma pelo botão "Salvar linha de base" da aba 1.1)${weight}`;
  if (!point || !baseline) return `IDP (desempenho de prazo): — (sem medição fechada)${weight}`;
  // Desde 16/12/2026 (0080), a linha de base de referência dos indicadores é dita como tal.
  const reference = `contra a linha de base ${baseline.reference ? 'de referência ' : ''}"${baseline.name}"`;
  const at = `IDP (desempenho de prazo) na medição nº ${point.number} de ${dmy(point.date)}`;
  if (point.idp === undefined) return `${at}: — (nada previsto até a data, ${reference})${weight}`;
  // IDP sobre o previsto (12/12/2026): o mesmo real sobre o cronograma atual, ao lado do IDP da linha de base.
  const current =
    point.idpCurrent !== undefined
      ? ` ${IDP_CURRENT_LABEL} (${IDP_CURRENT_HINT}): ${formatIdp(point.idpCurrent)} — ${IDP_TONE_LABEL[idpTone(point.idpCurrent)]} (real ${pct1(point.real)} ÷ previsto ${pct1(point.current)}).`
      : '';
  // Regra 4 (22/12/2026, decisão do usuário): o bloco fora da linha de base não entra no IDP.
  const outside = outsideIdpText(performance);
  const scope = outside
    ? ` ${outside[0].toUpperCase()}${outside.slice(1)}: o real e o planejado do IDP são só dos blocos da linha de base.`
    : '';
  return `${at}: ${formatIdp(point.idp)} — ${IDP_TONE_LABEL[idpTone(point.idp)]} (real ${pct1(point.real)} ÷ planejado ${pct1(point.planned)}, ${reference})${weight}${scope}${current}`;
}

/** A Linha de Balanço em texto: avanço medido × previsto da obra e de cada serviço, IDP, blocos atrasados e
 * medições. Avanço, previsto e IDP no peso vigente da aba (regra 7 do IDP, 11/11/2026). Desde 02/12/2026, depois
 * do esperado pela linha de base, as durações da linha de base do IDP e do planejamento, em meses. Puro. */
export function lobReport(lob: LobData, work: AgentWorkRef, today: string): string {
  // A carga do servidor pode vir sem `costs` (antes da migração 0044): sem orçamento, o peso é a duração.
  const data: LobData = { ...lob, costs: lob.costs ?? [] };
  const { activities } = data;
  // Dias úteis pelo calendário da obra (ausente = segunda a sexta), como na tela.
  const calendar = data.calendar;
  if (!activities.length) return `${workPrefix(work)} A Linha de Balanço não tem blocos lançados.`;
  const performance = lobPerformance(data);
  const weight = performance.weights.weight;
  const measured = measuredPercents(lob.measurements, lob.items, today);
  const physical = physicalProgress(activities, measured, weight) ?? 0;
  const planned = plannedProgress(activities, today, weight, calendar) ?? 0;
  // Esperado para hoje pela linha de base do IDP (01/12/2026, o terceiro número do cartão "Avanço físico").
  const idpBaseline = performance.baseline ? lob.baselines.find(b => b.id === performance.baseline!.id) : undefined;
  const baselinePlanned = idpBaseline
    ? (physicalProgress(activities, plannedPercents(activities, today, idpBaseline, calendar), weight) ?? 0)
    : undefined;
  const idpOf = new Map(servicePerformance(data, performance).map(row => [row.serviceId, row.idp]));
  const span = lobSpan(activities, calendar)!;
  const closed = closedMeasurements(lob.measurements).filter(m => m.date <= today);
  const last = closed.at(-1);
  const open = openMeasurement(lob.measurements);
  const lateBlocks = activities.filter(a => isLate(a, measured[a.id], today, calendar));
  const services = [...lob.services].sort((a, b) => a.orderIndex - b.orderIndex);
  const localName = new Map(lob.locals.map(l => [l.id, l.name]));
  const serviceName = new Map(services.map(s => [s.id, s.name]));
  const gap = Math.round(physical) - Math.round(planned);
  const lines = [
    `${workPrefix(work)} Linha de Balanço: ${plural(services.length, 'serviço', 'serviços')}, ${plural(lob.locals.length, 'local', 'locais')}, ${plural(activities.length, 'bloco', 'blocos')}; cronograma de ${dmy(span.start)} a ${dmy(span.finish)}.`,
    `Avanço físico medido: ${pct(physical)}; previsto para hoje: ${pct(planned)} (${gap === 0 ? 'em linha com o previsto' : `${Math.abs(gap)} pontos ${gap < 0 ? 'abaixo' : 'acima'} do previsto`}); ${weightingLabel(performance.weights.mode)}.`,
    idpLine(performance),
    last
      ? `Última medição fechada: nº ${last.number}, de ${dmy(last.date)}.`
      : 'Nenhuma medição fechada: o medido de todos os blocos é zero.',
  ];
  if (open)
    lines.push(`Medição nº ${open.number} aberta (em preenchimento), com data ${dmy(open.date)}: os valores dela ainda não contam.`);
  lines.push(`Blocos atrasados (previsto para hoje ao menos 10 pontos acima do medido): ${lateBlocks.length} de ${activities.length}.`);
  lines.push(
    baselinePlanned !== undefined && performance.baseline
      ? `Esperado para hoje pela linha de base "${performance.baseline.name}": ${pct(baselinePlanned)} (${Math.round(physical) === Math.round(baselinePlanned) ? 'em linha com a linha de base' : `medido ${Math.abs(Math.round(physical) - Math.round(baselinePlanned))} pontos ${physical < baselinePlanned ? 'abaixo' : 'acima'} da linha de base`}).`
      : 'Esperado pela linha de base: a obra não tem linha de base manual na Linha de Balanço.',
  );
  // Os cartões "Duração da linha de base" e "Duração do planejamento" da aba 1.1 (02/12/2026), com a linha de base do IDP.
  lines.push(`${lobDurationsText(lobDurations(data, performance.baseline?.id))}.`);

  lines.push('', 'serviço | equipe | locais | período | previsto hoje | medido | IDP na última medição | situação');
  for (const service of services) {
    const blocks = activities.filter(a => a.serviceId === service.id);
    if (!blocks.length) {
      lines.push(`${service.name} | ${service.team || '-'} | 0 | - | - | - | - | sem blocos`);
      continue;
    }
    const serviceIdp = idpOf.get(service.id);
    const serviceSpan = lobSpan(blocks, calendar)!;
    const p = plannedProgress(blocks, today, undefined, calendar) ?? 0;
    const m = physicalProgress(blocks, measured) ?? 0;
    const late = blocks.filter(a => isLate(a, measured[a.id], today, calendar));
    const worst = Math.max(0, ...late.map(a => delayDays(a, measured[a.id], today, calendar)));
    const situation =
      m >= 99.95
        ? 'concluído'
        : late.length
          ? `atrasado: ${late.length} de ${blocks.length} blocos, até ${plural(worst, 'dia útil', 'dias úteis')}`
          : p === 0 && m === 0
            ? 'a iniciar'
            : 'em dia';
    lines.push(
      `${service.name} | ${service.team || '-'} | ${blocks.length} | ${dmy(serviceSpan.start)}–${dmy(serviceSpan.finish)} | ${pct(p)} | ${pct(m)} | ${serviceIdp !== undefined ? formatIdp(serviceIdp) : '-'} | ${situation}`,
    );
  }

  // Marcos e tipos de ligação (16/12/2026, regras 20 a 22 do modelo da Giovanna).
  lines.push(...lobMilestoneReportLines(data, today));

  if (lateBlocks.length) {
    const causes = delayCauses(lob, today);
    const ranked = lateBlocks
      .map(a => ({ a, days: delayDays(a, measured[a.id], today, calendar) }))
      .sort((x, y) => y.days - x.days || x.a.start.localeCompare(y.a.start));
    lines.push('', `Blocos mais atrasados (${Math.min(ranked.length, MAX_LATE_BLOCKS)} de ${ranked.length}):`);
    for (const { a, days } of ranked.slice(0, MAX_LATE_BLOCKS))
      lines.push(lateLine(a, days, measured, causes, serviceName, localName, today, calendar));
  }
  return lines.join('\n');
}
const lateLine = (
  a: LobActivity,
  days: number,
  measured: Record<string, number>,
  causes: Map<string, string>,
  serviceName: Map<string, string>,
  localName: Map<string, string>,
  today: string,
  calendar?: LobCalendar,
) =>
  `- ${serviceName.get(a.serviceId) ?? '?'} · ${a.localId === null ? 'Obra inteira' : (localName.get(a.localId) ?? '?')} | previsto ${pct(plannedPercent(a, today, calendar))} | medido ${pct(measured[a.id] ?? 0)} | atraso de ${plural(days, 'dia útil', 'dias úteis')}${causes.get(a.id) ? ` | motivo: ${causes.get(a.id)}` : ''}`;

/** "25/11/2026 14:03" no fuso das obras; carimbo inválido volta como veio. */
const stampOf = (value: string) => (Number.isNaN(Date.parse(value)) ? value : formatTimestamp(value).replace(',', ''));

/** As alterações mais recentes do histórico da Linha de Balanço em texto (25/11/2026): quando, quem, o que mudou
 * e quantos blocos. `null` = histórico indisponível no sistema. Puro. */
export function lobHistoryReport(history: readonly LobHistoryItem[] | null): string {
  if (!history) return 'Histórico de alterações: ainda não disponível no sistema.';
  const items = history.slice(0, LOB_HISTORY_ITEMS);
  if (!items.length)
    return `Histórico de alterações: nenhuma alteração registrada desde ${LOB_HISTORY_SINCE} (antes disso o sistema não guardava quem alterou).`;
  const lines = [
    `Últimas alterações (${items.length}, da mais recente para a mais antiga; o histórico conta desde ${LOB_HISTORY_SINCE}, sem as medições, e custos aparecem só como contagem):`,
    'quando | quem | o que mudou | blocos',
  ];
  for (const item of items) {
    const blocks = Number.isFinite(item.blocks) ? String(item.blocks) : '-';
    lines.push(
      `${stampOf(item.occurredAt)} | ${item.authorName.trim() || 'autor não identificado'} | ${cut(item.text.trim() || item.action, 160)} | ${blocks}`,
    );
  }
  return lines.join('\n');
}

async function lobTool(args: Record<string, unknown>, ctx: GlobalToolContext): Promise<GlobalToolOutcome> {
  const resolved = resolveWork(args.obra, ctx);
  if ('error' in resolved) return failure(resolved.error);
  const { work } = resolved;
  const readHistory = ctx.loader.lobHistory;
  // O histórico é lido junto com a Linha de Balanço; se ele falhar, a consulta sai sem ele, com o aviso.
  const [loaded, history] = await Promise.all([
    attempt(() => ctx.loader.lob(work.id), ctx, 'consultar_lob', work.id),
    readHistory ? attempt(() => readHistory(work.id, LOB_HISTORY_ITEMS), ctx, 'consultar_lob', work.id) : undefined,
  ]);
  if (!loaded.ok) return readFailure('a Linha de Balanço', work);
  if (!loaded.value)
    return {
      result: `${workPrefix(work)} A Linha de Balanço ainda não está disponível no sistema.`,
      consulted: `Linha de Balanço · ${work.name}`,
      workIds: [work.id],
    };
  const report = lobReport(loaded.value, work, ctx.today);
  const historyText = !history ? '' : history.ok ? lobHistoryReport(history.value) : 'Histórico de alterações: não foi possível ler agora.';
  return {
    // Obra com muitos serviços: o corte de `MAX_RESULT_CHARS` cai na tabela, nunca no histórico do fim.
    result: historyText ? `${capResult(report, MAX_RESULT_CHARS - historyText.length - 2)}\n\n${historyText}` : report,
    consulted: `Linha de Balanço · ${work.name}`,
    workIds: [work.id],
  };
}

// ─── Configurações da obra ──────────────────────────────────────────────────────

async function settingsTool(args: Record<string, unknown>, ctx: GlobalToolContext): Promise<GlobalToolOutcome> {
  const tool = 'consultar_configuracoes_obra';
  const resolved = resolveWork(args.obra, ctx);
  if ('error' in resolved) return failure(resolved.error);
  const { work } = resolved;
  const readDaily = ctx.loader.daily;
  const [settings, workCtx, lob, daily] = await Promise.all([
    attempt(() => ctx.loader.workSettings(work.id), ctx, tool, work.id),
    attempt(() => ctx.loader.workContext(work.id), ctx, tool, work.id),
    attempt(() => ctx.loader.lob(work.id), ctx, tool, work.id),
    readDaily ? attempt(() => readDaily(work.id), ctx, tool, work.id) : Promise.resolve(undefined),
  ]);
  if (!settings.ok && !workCtx.ok && !lob.ok) return readFailure('as configurações', work);
  const unreadable = 'não foi possível ler agora';
  const lines = [`${workPrefix(work)} Configurações da obra:`, `- Situação: ${work.active ? 'ativa' : 'inativa'}.`];
  const weekOne = (settings.ok ? settings.value.weekOne : undefined) ?? (workCtx.ok ? workCtx.value.weekOne : undefined);
  if (weekOne) {
    const monday = startOfWeek(weekOne);
    const current = startOfWeek(ctx.today);
    lines.push(
      `- Semana 1: a que começa na segunda-feira ${dmy(monday)}; semana atual: ${weekNumberFrom(monday, current)} (segunda-feira ${dmy(current)}).`,
    );
  } else
    lines.push(
      settings.ok ? '- Semana 1: não configurada (os números de semana saem da primeira linha da planilha).' : `- Semana 1: ${unreadable}.`,
    );
  lines.push(`- Local (cidade/endereço): ${settings.ok ? settings.value.place?.trim() || 'não informado' : unreadable}.`);
  if (workCtx.ok) {
    const teams = workCtx.value.data.teams
      .filter(t => t.workId === work.id)
      .sort((a, b) => a.company.localeCompare(b.company, 'pt-BR') || a.name.localeCompare(b.name, 'pt-BR'));
    lines.push(
      `- Equipes cadastradas: ${teams.length}${teams.length ? ' (empresa · equipe, capacidade em atividades simultâneas por semana)' : ''}.`,
    );
    for (const t of teams.slice(0, MAX_TEAMS)) lines.push(`  - ${t.company || '-'} · ${t.name} (capacidade ${t.weeklyCapacity})`);
    if (teams.length > MAX_TEAMS) lines.push(`  (Mostrando ${MAX_TEAMS} de ${teams.length} equipes.)`);
  } else lines.push(`- Equipes: ${unreadable}.`);
  if (!lob.ok) lines.push(`- Locais da obra: ${unreadable}.`);
  else if (!lob.value) lines.push('- Locais da obra: a Linha de Balanço ainda não está disponível no sistema.');
  else {
    const locals = [...lob.value.locals].sort((a, b) => a.orderIndex - b.orderIndex);
    lines.push(
      locals.length
        ? `- Locais da obra (${locals.length}, de baixo para cima): ${locals.map(l => l.name).join(', ')}.`
        : '- Locais da obra: nenhum cadastrado.',
    );
  }
  // Responsáveis pelo Diário de Obra (20/12/2026): só quando a leitura deu certo e a lista existe; o resto (diário de
  // hoje, dias sem envio, quem está marcado e não recebe) é de consultar_diario.
  const responsibles = daily?.ok ? daily.value?.responsibles : undefined;
  if (daily?.ok && daily.value && responsibles) {
    const receiving = responsibles.filter(person => !person.block).map(person => person.name.trim() || 'Pessoa sem nome');
    lines.push(
      receiving.length
        ? `- Responsáveis pelo Diário de Obra (recebem o lembrete das 10h e das 15h): ${receiving.join(', ')}.`
        : daily.value.siengeLinked
          ? '- Responsáveis pelo Diário de Obra: nenhum (ninguém recebe o lembrete das 10h e das 15h).'
          : '- Responsáveis pelo Diário de Obra: nenhum; a obra não está ligada ao Sienge, então não há lembrete.',
    );
  }
  return { result: lines.join('\n'), consulted: `Configurações · ${work.name}`, workIds: [work.id] };
}

// ─── Terminalidade, segurança do trabalho e estoque ─────────────────────────────

interface ModuleTool<T> {
  tool: string;
  /** "Terminalidade", para o selo. */
  label: string;
  /** "a terminalidade", para as frases. */
  what: string;
  load: (workId: string) => Promise<T | null>;
  report: (entries: ModuleReportEntry<T>[], input: Record<string, unknown>, today: string) => string;
}

/** O estoque da obra e, ao lado, as entradas de nota (07/12/2026). As entradas vêm do banco do Obra 360, não do
 * Sienge: a falha da leitura delas não derruba o relatório (sai como "não foi possível lê-las agora", e a causa vai
 * a `onError`), e o carregador sem `stockEntries` deixa o relatório como era. Sem o estoque (módulo não liberado
 * ou migrações do estoque faltando), nada sai. */
async function loadStockWithEntries(workId: string, ctx: GlobalToolContext, tool: string): Promise<StockReportData | null> {
  const readEntries = ctx.loader.stockEntries;
  const [stock, entries] = await Promise.all([
    ctx.loader.stock ? ctx.loader.stock(workId) : Promise.resolve(null),
    readEntries
      ? readEntries(workId).catch((cause: unknown): StockEntriesState => {
          ctx.onError?.(cause, { tool, workId });
          return { status: 'error' };
        })
      : Promise.resolve(null),
  ]);
  if (!stock) return null;
  return entries ? { ...stock, entries } : stock;
}

/** Uma obra ou "todas": lê cada obra em paralelo, pula as sem o módulo (e diz quais) e passa as entradas ao
 * relatório do módulo, com a entrada da ferramenta sem `obra`. */
/** A programação das NCs da FVS no curto prazo de uma obra (10/12/2026): as linhas ligadas a uma NC (`ncScheduleOf`) e a
 * numeração de semanas da planilha (semana 1 das configurações; sem ela, a primeira semana com linha). A falha da
 * leitura não derruba a resposta da FVS: vira "indisponível" no texto. */
async function fvsNcPlanning(workId: string, ctx: GlobalToolContext, tool: string): Promise<FvsNcPlanning> {
  try {
    const work = await ctx.loader.workContext(workId);
    const rows = work.data.commitments.filter(c => c.workId === workId);
    const weekOne = workWeekOne(rows, work.weekOne, ctx.today);
    return { status: 'ok', schedule: ncScheduleOf(rows), weekNumber: weekStart => weekNumberFrom(weekOne, weekStart) };
  } catch (cause) {
    ctx.onError?.(cause, { tool, workId });
    return { status: 'unavailable' };
  }
}

async function runModuleTool<T>(m: ModuleTool<T>, args: Record<string, unknown>, ctx: GlobalToolContext): Promise<GlobalToolOutcome> {
  const all = isAllWorks(args.obra);
  let targets: AgentWorkRef[];
  if (all) targets = ctx.works;
  else {
    const resolved = resolveWork(args.obra, ctx);
    if ('error' in resolved) return failure(resolved.error);
    targets = [resolved.work];
  }
  if (!targets.length) return failure('A pessoa não tem nenhuma obra liberada.');
  const reads = await Promise.all(targets.map(async work => ({ work, read: await attempt(() => m.load(work.id), ctx, m.tool, work.id) })));
  const entries: ModuleReportEntry<T>[] = [];
  const unavailable: AgentWorkRef[] = [];
  const failed: AgentWorkRef[] = [];
  for (const { work, read } of reads) {
    if (!read.ok) failed.push(work);
    else if (read.value === null || read.value === undefined) unavailable.push(work);
    else entries.push({ workId: work.id, workName: work.name, data: read.value });
  }
  if (!all) {
    const work = targets[0];
    if (failed.length) return readFailure(m.what, work);
    if (!entries.length)
      return {
        result: `${workPrefix(work)} ${m.label} ainda não está disponível no sistema.`,
        consulted: `${m.label} · ${work.name}`,
        workIds: [work.id],
      };
    return {
      result: `${workPrefix(work)} ${m.report(entries, withoutObra(args), ctx.today)}`,
      consulted: `${m.label} · ${work.name}`,
      workIds: [work.id],
    };
  }
  const names = (works: AgentWorkRef[]) => works.map(w => w.name).join(', ');
  const notes = [
    unavailable.length ? `Sem ${m.what} disponível no sistema: ${names(unavailable)}.` : '',
    failed.length ? `Não foi possível ler agora: ${names(failed)}.` : '',
  ].filter(Boolean);
  if (!entries.length) {
    const result = [`Nenhuma obra com ${m.what} para comparar.`, ...notes].join('\n');
    return failed.length ? { result, error: true, workIds: [] } : { result, consulted: `${m.label} · todas as obras`, workIds: [] };
  }
  return {
    result: [m.report(entries, withoutObra(args), ctx.today), ...notes].join('\n'),
    consulted: `${m.label} · todas as obras`,
    workIds: entries.map(e => e.workId),
  };
}

// ─── Cronograma de suprimentos ──────────────────────────────────────────────────

/** `consultar_suprimentos` (cronograma de suprimentos, 15/12/2026): a leitura é uma só, de todas as obras liberadas à
 * pessoa (como a aba Suprimentos), e a obra pedida recorta o texto. Sem o carregador (testes antigos e o smoke)
 * responde que o cronograma não está disponível; `null` do carregador = módulo Suprimentos não liberado;
 * `available: false` = a mensagem da migração 0078. A entrada (foco, insumo, situação, tipo, dias) é conferida antes
 * de ler. */
async function supplyTool(args: Record<string, unknown>, ctx: GlobalToolContext): Promise<GlobalToolOutcome> {
  const tool = SUPPLY_TOOL_SPEC.name;
  const parsed = parseSupplyInput(withoutObra(args));
  if (!parsed.ok) return failure(parsed.error);
  let work: AgentWorkRef | undefined;
  if (text(args.obra) && !isAllWorks(args.obra)) {
    const resolved = resolveWork(args.obra, ctx);
    if ('error' in resolved) return failure(resolved.error);
    work = resolved.work;
  }
  const read = ctx.loader.supply;
  if (!read)
    return {
      result: 'O cronograma de suprimentos (aba Suprimentos do Dashboard geral) ainda não está disponível no sistema.',
      workIds: [],
    };
  const loaded = await attempt(() => read(), ctx, tool, work?.id);
  if (!loaded.ok) return failure('Não foi possível ler o cronograma de suprimentos agora. Tente de novo em instantes.');
  if (!loaded.value)
    return failure(
      'A aba Suprimentos (cronograma de suprimentos) não está liberada para esta pessoa: um administrador dá a ela uma classe de usuário com o módulo Suprimentos, em Configurações.',
    );
  if (!loaded.value.available) return failure(loaded.value.message);
  const names = Object.fromEntries(ctx.works.map(w => [w.id, w.name]));
  const report = supplyReport(
    loaded.value,
    { ...(work ? { work: { id: work.id, name: work.name, code: work.code } } : {}), names },
    parsed.value,
  );
  return { result: report.text, consulted: work ? `Suprimentos · ${work.name}` : 'Suprimentos', workIds: report.workIds };
}

// ─── Despachante ────────────────────────────────────────────────────────────────

async function dispatch(name: string, args: Record<string, unknown>, ctx: GlobalToolContext): Promise<GlobalToolOutcome> {
  if (WORK_TOOLS.includes(name)) return runWorkTool(name, args, ctx);
  switch (name) {
    case 'consultar_manual':
      return consultManual(args, ctx);
    case 'panorama_obras':
      return panorama(args, ctx);
    case 'resumo_obra':
      return workSummary(args, ctx);
    case 'consultar_vagoes':
      return wagonsTool(args, ctx);
    case 'consultar_lob':
      return lobTool(args, ctx);
    case 'consultar_configuracoes_obra':
      return settingsTool(args, ctx);
    case TERMINALITY_TOOL_SPEC.name:
      return runModuleTool<TerminalityData>(
        { tool: name, label: 'Terminalidade', what: 'a terminalidade', load: id => ctx.loader.terminality(id), report: terminalityReport },
        args,
        ctx,
      );
    case SAFETY_TOOL_SPEC.name:
      return runModuleTool<SafetyData>(
        {
          tool: name,
          label: 'Segurança do trabalho',
          what: 'a segurança do trabalho',
          load: id => ctx.loader.safety(id),
          report: safetyReport,
        },
        args,
        ctx,
      );
    case STOCK_TOOL_SPEC.name:
      return runModuleTool<StockReportData>(
        {
          tool: name,
          label: 'Estoque',
          what: 'o estoque',
          load: id => loadStockWithEntries(id, ctx, name),
          report: stockModuleReport,
        },
        args,
        ctx,
      );
    case FVS_TOOL_SPEC.name: {
      // A entrada é conferida antes de ler: a FVS só é chamada com foco, situação e período válidos.
      const parsed = parseFvsInput(withoutObra(args), ctx.today);
      if (!parsed.ok) return failure(parsed.error);
      // "Todas" as obras: o resumo de cada uma (painel e PQT), com o período pedido quando é de dias.
      const asked = parsed.value.request;
      const period = asked.foco !== 'evolucao' && asked.de && asked.ate ? { de: asked.de, ate: asked.ate } : {};
      const request: FvsRequest = isAllWorks(args.obra) ? { foco: 'resumo', light: true, ...period } : asked;
      // NCs de uma obra (10/12/2026): as linhas do curto prazo ligadas a cada NC, para dizer "programada na semana N".
      const planningOf = new Map<string, FvsNcPlanning>();
      return runModuleTool<FvsRead>(
        {
          tool: name,
          label: 'FVS',
          what: 'a FVS',
          load: async id => {
            if (!ctx.loader.fvs) return null;
            const read = await ctx.loader.fvs(id, request);
            if (request.foco === 'ncs' && read.status === 'ok' && read.ncs?.length) planningOf.set(id, await fvsNcPlanning(id, ctx, name));
            return read;
          },
          report: (entries, input, today) =>
            fvsReport(entries, input, today, entries.length === 1 ? planningOf.get(entries[0].workId) : undefined),
        },
        args,
        ctx,
      );
    }
    case PRESENCE_TOOL_SPEC.name: {
      // O período é conferido antes de ler; o mesmo vale para todas as obras.
      const parsed = parsePresenceInput(withoutObra(args), ctx.today);
      if (!parsed.ok) return failure(parsed.error);
      return runModuleTool<PresenceRead>(
        {
          tool: name,
          label: 'Lista de presença',
          what: 'a lista de presença',
          load: async id => (ctx.loader.presence ? ctx.loader.presence(id, parsed.value) : null),
          report: presenceReport,
        },
        args,
        ctx,
      );
    }
    case COST_TOOL_SPEC.name:
      // O pacote só faz sentido numa obra; com "todas", sai a linha de cada obra e a soma.
      return runModuleTool<CostRead>(
        {
          tool: name,
          label: 'Controle de custos',
          what: 'o controle de custos',
          load: async id => (ctx.loader.costControl ? ctx.loader.costControl(id) : null),
          report: costReport,
        },
        args,
        ctx,
      );
    case DAILY_TOOL_SPEC.name:
      // A situação de obra ativa vem da lista de obras da pessoa: obra inativa fica fora do lembrete (regra 7).
      return runModuleTool<DailyRead>(
        {
          tool: name,
          label: 'Diário de Obra',
          what: 'o Diário de Obra',
          load: async id => {
            const read = ctx.loader.daily ? await ctx.loader.daily(id) : null;
            return read ? { ...read, active: ctx.works.find(work => work.id === id)?.active !== false } : null;
          },
          report: dailyReport,
        },
        args,
        ctx,
      );
    case SUPPLY_TOOL_SPEC.name:
      return supplyTool(args, ctx);
    default:
      return failure(`Ferramenta "${name}" não existe.`);
  }
}

/** Executa uma ferramenta da Claudia geral pelo nome. Nunca lança: qualquer falha vira resultado de erro em
 * português, e todo texto sai cortado em `MAX_RESULT_CHARS`. A exceção é o manual, que já tem os limites dele
 * (seções até 7 mil caracteres; o índice, devolvido quando o tema não casa, passa de 12 mil e não pode sair cortado). */
export async function runGlobalTool(name: string, input: unknown, ctx: GlobalToolContext): Promise<GlobalToolOutcome> {
  let outcome: GlobalToolOutcome;
  try {
    outcome = await dispatch(name, asRecord(input), ctx);
  } catch (cause) {
    ctx.onError?.(cause, { tool: name });
    outcome = failure('Não foi possível concluir esta consulta agora. Tente de novo em instantes.');
  }
  return name === 'consultar_manual' ? outcome : { ...outcome, result: capResult(outcome.result) };
}
