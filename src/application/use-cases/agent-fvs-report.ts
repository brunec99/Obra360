import { nameKey } from '../../domain/agent-briefing';
import { compareText } from '../../domain/commitment-order';
import {
  FVS_FOCI,
  fvsLocalPath,
  fvsNcClosed,
  fvsNcContractor,
  fvsNcKind,
  fvsNcOpen,
  fvsNcOtherResponsible,
  fvsNcStatusLabel,
  fvsNcVisible,
  fvsOriginLabel,
  fvsPhaseLabel,
  fvsReleaseSituationLabel,
  fvsSeverityLabel,
  fvsSheetSituationLabel,
  fvsSheetStatusLabel,
  type FvsAudit,
  type FvsFocus,
  type FvsMonth,
  type FvsNc,
  type FvsPanel,
  type FvsRead,
  type FvsRelease,
  type FvsRequest,
  type FvsSheet,
  type FvsWork,
} from '../../domain/fvs';
import type { NcSchedule } from '../../domain/fvs-ncs';
import { ncScheduleText } from '../../domain/fvs-ncs-week';
import type { AgentToolSpec } from './agent-tools';
import type { ModuleReportEntry } from './agent-module-reports';

/** `consultar_fvs` (01/12/2026): a Claudia geral lê a FVS, o sistema de Fichas de Verificação de Serviço que fica à
 * parte (feito pelo Thiago, no Hub de Engenharia). Só leitura, pela consulta que o Thiago publicou; o servidor do
 * Obra 360 guarda a chave e devolve aqui o que leu (`FvsRead`). Funções puras: a despachante
 * (`agent-global-tools.ts`) resolve a obra, valida a entrada com `parseFvsInput` antes de ler e passa as entradas a
 * `fvsReport`. Uma obra = o detalhe do foco pedido; "todas" = o resumo de cada obra.
 *
 * Desde 10/12/2026 (pendência C4 da etapa 1 das NCs da FVS): no foco "ncs" de uma obra, a despachante lê também as
 * linhas do curto prazo da obra ligadas a uma NC (`fvsNcId`) e passa `FvsNcPlanning`; cada NC programada sai com
 * "programada na semana N (Sim/Não/sem apontamento)", na numeração de semanas da obra, e o cabeçalho diz quantas da
 * seleção estão programadas. Sem essa leitura, o texto avisa que a programação está indisponível. */

// ─── Limites ────────────────────────────────────────────────────────────────────

const MAX_CHARS = 11_500;
const DEFAULT_LIMIT = 40;
const MAX_LIMIT = 150;
const GROUPS_SHOWN = 15;
const DESCRIPTION_CHARS = 110;
/** A Evolução sem período pedido: o mês atual e os dois anteriores. */
const EVOLUTION_DEFAULT_MONTHS = 3;
const EVOLUTION_MAX_MONTHS = 24;
const PERIOD_MAX_DAYS = 366;

// ─── Spec ───────────────────────────────────────────────────────────────────────

const SITUATIONS: Record<'fichas' | 'ncs' | 'liberacoes', readonly string[]> = {
  fichas: ['em_andamento', 'vencidas', 'sem_liberacao', 'aguardando', 'assinadas', 'todas'],
  ncs: ['abertas', 'vencidas', 'graves', 'encerradas', 'canceladas', 'todas'],
  liberacoes: ['pendentes', 'atrasadas', 'sem_liberacao', 'concluidas', 'todas'],
};
const DEFAULT_SITUATION = { fichas: 'em_andamento', ncs: 'abertas', liberacoes: 'pendentes' } as const;

export const FVS_TOOL_SPEC: AgentToolSpec = {
  name: 'consultar_fvs',
  description:
    'Consulta a FVS (Fichas de Verificação de Serviço), o sistema de qualidade que fica à parte do Obra 360 (fvs.atrincorporadora.com.br, mesmo login do Portal), de uma obra ou de todas. Só leitura: fichas, NCs e datas são lançadas na própria FVS. Escolha o "foco": resumo (padrão: o painel da FVS — fichas abertas, fechadas, em andamento e aguardando assinatura com vencidas e sem data de liberação; NCs registradas, resolvidas e em aberto, com graves, vencidas e prazo médio para resolver; risco assumido; NCs em aberto por empreiteiro; auditoria PQT do mês), fichas (cada ficha: serviço, local, empreiteiro, situação, liberação, vencimento e assinatura), ncs (cada NC: severidade, local, serviço, empreiteiro que corrige, descrição, abertura, prazo, situação e origem; NC de ficha ou apontamento da Terminalização), liberacoes (o cronograma da FVS: cada par local × serviço com a data de liberação digitada na FVS, a meta em dias e se a ficha saiu em dia), evolucao (mês a mês: fichas assinadas, NCs abertas e resolvidas, itens inspecionados, locais com ficha) ou pqt (auditorias PQT: mês, situação, nota e classificação). Com "todas" as obras sai o resumo de cada uma; o detalhe é de uma obra por vez. Os locais e serviços da FVS são cadastros dela, diferentes dos locais e serviços da Linha de Balanço: não misture. A data de liberação da FVS é digitada na tela de cronograma da FVS, não vem do planejamento do Obra 360. Obra sem correspondente na FVS ou consulta não configurada no servidor voltam com o motivo: repasse-o e não estime números. As NCs abertas também aparecem no painel "NCs da FVS" do curto prazo (1.3), de onde o planejador as leva para a semana como linhas da planilha. No foco ncs de uma obra, cada NC que tem linha na planilha do curto prazo da obra sai com "programada na semana N (Sim/Não/sem apontamento)" (número da semana da obra, como a planilha mostra; sem apontamento = a linha ainda sem Status) e o cabeçalho diz quantas da seleção estão programadas; NC sem essa marca não tem linha na planilha. Quem marca Sim/Não é a obra no curto prazo: NC resolvida na FVS não vira Sim sozinha.',
  input_schema: {
    type: 'object',
    properties: {
      obra: {
        type: 'string',
        description: 'Nome, sigla ou id da obra, ou "todas" para todas as obras. Sem ela, vale a obra da tela em que a pessoa está.',
      },
      foco: { type: 'string', enum: [...FVS_FOCI], description: 'O que detalhar (padrão resumo).' },
      situacao: {
        type: 'string',
        enum: [...new Set([...SITUATIONS.fichas, ...SITUATIONS.ncs, ...SITUATIONS.liberacoes])],
        description:
          'Filtro da lista. fichas: em_andamento (padrão; ainda não assinadas), vencidas, sem_liberacao, aguardando (preenchidas, aguardando a assinatura do engenheiro), assinadas, todas. ncs: abertas (padrão; inclui as em correção), vencidas (abertas com prazo passado), graves (abertas e graves), encerradas (resolvidas, verificadas ou por concessão), canceladas, todas. No foco ncs, NC em correção conta como aberta; o resumo repete a conta do painel da própria FVS. liberacoes: pendentes (padrão; liberado e sem ficha assinada), atrasadas, sem_liberacao, concluidas, todas.',
      },
      busca: {
        type: 'string',
        description: 'Trecho do local, do serviço (nome ou código da ficha), do empreiteiro ou da descrição da NC, sem acento nem caixa.',
      },
      de: {
        type: 'string',
        description:
          'Início do período (AAAA-MM-DD; mande com "ate"). No resumo e nas fichas, o período do painel da FVS; nas NCs, pela data de abertura; nas liberações, pela data de liberação; na evolução, o mês desta data (padrão: o mês atual e os dois anteriores).',
      },
      ate: { type: 'string', description: 'Fim do período (AAAA-MM-DD, o dia incluso; mande com "de").' },
      limite: { type: 'number', description: `Quantas linhas listar (padrão ${DEFAULT_LIMIT}, no máximo ${MAX_LIMIT}).` },
    },
    additionalProperties: false,
  },
};

// ─── Entrada ────────────────────────────────────────────────────────────────────

export interface FvsInput {
  request: FvsRequest;
  situacao?: string;
  busca?: string;
  limite: number;
  /** Período pedido nas liberações, filtrado aqui (a FVS não recorta essa consulta por data). */
  releasePeriod?: { de: string; ate: string };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const str = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const validDay = (value: string) => DAY.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
const dayNumber = (value: string) => Date.parse(`${value.slice(0, 10)}T00:00:00Z`) / 86_400_000;
const monthOf = (value: string) => value.slice(0, 7);
function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const index = y * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}
const monthsBetween = (from: string, to: string) => {
  const [y1, m1] = from.split('-').map(Number);
  const [y2, m2] = to.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1) + 1;
};

/** Valida a entrada antes de qualquer leitura. `today` em AAAA-MM-DD (São Paulo). */
export function parseFvsInput(input: Record<string, unknown>, today: string): { ok: true; value: FvsInput } | { ok: false; error: string } {
  const foco = (str(input.foco) || 'resumo') as FvsFocus;
  if (!FVS_FOCI.includes(foco)) return { ok: false, error: `Foco "${str(input.foco)}" não existe. Use: ${FVS_FOCI.join(', ')}.` };
  const situacao = str(input.situacao);
  if (situacao) {
    const allowed = foco === 'fichas' || foco === 'ncs' || foco === 'liberacoes' ? SITUATIONS[foco] : [];
    if (!allowed.includes(situacao))
      return {
        ok: false,
        error: allowed.length
          ? `Situação "${situacao}" não vale para o foco ${foco}. Use: ${allowed.join(', ')}.`
          : `O foco ${foco} não tem filtro de situação; use fichas, ncs ou liberacoes.`,
      };
  }
  const de = str(input.de),
    ate = str(input.ate);
  if (!!de !== !!ate) return { ok: false, error: 'Mande "de" e "ate" juntos, ou nenhum dos dois.' };
  if (de && (!validDay(de) || !validDay(ate))) return { ok: false, error: 'Datas no formato AAAA-MM-DD, como 2026-11-30.' };
  if (de && de > ate) return { ok: false, error: '"de" vem depois de "ate".' };
  const rawLimit = typeof input.limite === 'number' && Number.isFinite(input.limite) ? Math.floor(input.limite) : DEFAULT_LIMIT;
  const limite = Math.min(MAX_LIMIT, Math.max(1, rawLimit));
  const busca = str(input.busca) || undefined;
  const base = { ...(situacao ? { situacao } : {}), ...(busca ? { busca } : {}), limite };

  if (foco === 'evolucao') {
    const to = ate ? monthOf(ate) : monthOf(today);
    const from = de ? monthOf(de) : shiftMonth(to, -(EVOLUTION_DEFAULT_MONTHS - 1));
    if (monthsBetween(from, to) > EVOLUTION_MAX_MONTHS)
      return { ok: false, error: `A evolução vai até ${EVOLUTION_MAX_MONTHS} meses: diminua o período.` };
    return { ok: true, value: { ...base, request: { foco, de: from, ate: to } } };
  }
  if (de && dayNumber(ate) - dayNumber(de) + 1 > PERIOD_MAX_DAYS)
    return { ok: false, error: `O período vai até ${PERIOD_MAX_DAYS} dias: diminua o intervalo.` };
  // As liberações não têm período na FVS: o recorte é feito aqui, pela data de liberação.
  if (foco === 'liberacoes') return { ok: true, value: { ...base, request: { foco }, ...(de ? { releasePeriod: { de, ate } } : {}) } };
  // pqt não tem período.
  if (foco === 'pqt') return { ok: true, value: { ...base, request: { foco } } };
  return { ok: true, value: { ...base, request: { foco, ...(de ? { de, ate } : {}) } } };
}

// ─── Formatação ─────────────────────────────────────────────────────────────────

const dmy = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;
const SP = 'America/Sao_Paulo';
/** AAAA-MM-DD do dia de São Paulo: data pura como está; instante com fuso convertido (20:54 UTC de 30/11 ainda é 30/11). */
function dayKey(value: string): string {
  if (DAY.test(value)) return value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value.slice(0, 10) : date.toLocaleDateString('en-CA', { timeZone: SP });
}
const day = (value: string | null | undefined) => (value ? dmy(dayKey(value)) : '');
function moment(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const hour = date.toLocaleTimeString('pt-BR', { timeZone: SP, hour: '2-digit', minute: '2-digit' });
  return `${hour} de ${date.toLocaleDateString('pt-BR', { timeZone: SP })}`;
}
const monthLabel = (month: string) => `${month.slice(5, 7)}/${month.slice(0, 4)}`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const decimal = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const percent = (num: number, den: number) => (den ? `${decimal((num / den) * 100)}%` : '—');
const cut = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
/** Dias corridos de `from` até `to` (AAAA-MM-DD ou instante). */
const daysFrom = (from: string, to: string) => Math.round(dayNumber(dayKey(to)) - dayNumber(dayKey(from)));

function workLine(work: FvsWork): string {
  const tags = [
    work.sigla,
    fvsPhaseLabel(work.fase),
    work.ativo ? '' : 'inativa na FVS',
    work.fvs_fora_do_painel ? 'fora do painel da FVS' : '',
  ].filter(Boolean);
  return `${work.nome}${tags.length ? ` (${tags.join(', ')})` : ''}`;
}
function periodLabel(request: FvsRequest): string {
  if (!request.de || !request.ate) return '';
  return request.foco === 'evolucao'
    ? ` · meses ${monthLabel(request.de)} a ${monthLabel(request.ate)}`
    : ` · período ${dmy(request.de)} a ${dmy(request.ate)}`;
}
function header(read: Extract<FvsRead, { status: 'ok' }>, title: string): string {
  return `FVS · ${title} · obra na FVS: ${workLine(read.work)} · lido às ${moment(read.readAt)}${periodLabel(read.request)}`;
}

/** Adiciona linhas até o limite pedido e o de caracteres, com o aviso do que ficou de fora. */
function pushList(lines: string[], items: string[], limit: number, refine: string): void {
  let used = lines.reduce((sum, line) => sum + line.length + 1, 0);
  let shown = 0;
  for (const item of items) {
    if (shown >= limit || used + item.length + 1 > MAX_CHARS - 300) break;
    lines.push(item);
    used += item.length + 1;
    shown++;
  }
  if (shown < items.length) lines.push(`(mostrando ${shown} de ${items.length}; ${refine})`);
}
function countBy<T>(items: readonly T[], key: (item: T) => string): [string, number][] {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || compareText(a[0], b[0]));
}
function groupsLine(label: string, groups: [string, number][]): string {
  if (!groups.length) return '';
  const shown = groups.slice(0, GROUPS_SHOWN).map(([name, n]) => `${name} ${n}`);
  const rest = groups.slice(GROUPS_SHOWN).reduce((sum, [, n]) => sum + n, 0);
  return `${label}: ${shown.join('; ')}${rest ? `; outros ${rest}` : ''}.`;
}
const matches = (needle: string | undefined, ...haystack: (string | null | undefined)[]) => {
  if (!needle) return true;
  const key = nameKey(needle);
  return nameKey(haystack.filter(Boolean).join(' ')).includes(key);
};

/** Nome de cada empreiteiro pelo id, a partir das fichas (as NCs e o painel trazem só o id). */
function contractorNames(fichas: readonly FvsSheet[] | undefined): Map<string, string> {
  const names = new Map<string, string>();
  for (const f of fichas ?? []) if (f.empreiteiro_id && f.empreiteiro_nome) names.set(f.empreiteiro_id, f.empreiteiro_nome.trim());
  return names;
}
const sheetService = (f: Pick<FvsSheet, 'ficha_codigo' | 'ficha_nome'>) =>
  [f.ficha_codigo, f.ficha_nome].filter(Boolean).join(' ') || 'ficha sem nome';

// ─── Resumo (painel e PQT) ──────────────────────────────────────────────────────

function auditLine(audit: FvsAudit): string {
  const parts = [
    `${monthLabel(audit.mes_referencia)}: ${audit.status === 'em_andamento' ? 'em andamento' : audit.status.replace(/_/g, ' ')}`,
    audit.versao !== null && audit.versao !== undefined ? `versão ${audit.versao}` : '',
    audit.auditor_nome ? `auditor ${audit.auditor_nome}` : '',
    audit.data_auditoria ? `auditoria de ${day(audit.data_auditoria)}` : '',
    audit.nota_pqt !== null && audit.nota_pqt !== undefined ? `nota ${decimal(audit.nota_pqt)}` : 'sem nota',
    audit.classificacao ? `classificação ${audit.classificacao}` : '',
    audit.finalizada_em ? `encerrada em ${day(audit.finalizada_em)}` : '',
  ].filter(Boolean);
  return parts.join(', ');
}
/** Indicadores da auditoria, lidos de forma genérica (nenhuma auditoria tinha indicador em 01/12/2026). */
function indicatorLines(audit: FvsAudit): string[] {
  return (audit.indicadores ?? []).slice(0, 20).map(item => {
    if (!item || typeof item !== 'object') return `  - ${String(item)}`;
    const record = item as Record<string, unknown>;
    const name = [record.codigo, record.nome ?? record.titulo ?? record.indicador]
      .filter(v => typeof v === 'string' || typeof v === 'number')
      .join(' ');
    const values = ['valor', 'nota', 'meta', 'resultado', 'percentual']
      .filter(key => record[key] !== undefined && record[key] !== null)
      .map(key => `${key} ${String(record[key])}`);
    return `  - ${name || 'indicador'}${values.length ? `: ${values.join(', ')}` : ''}`;
  });
}
const sortedAudits = (pqt: readonly FvsAudit[] | undefined) =>
  [...(pqt ?? [])].sort((a, b) => compareText(b.mes_referencia, a.mes_referencia));

function panelLines(p: FvsPanel, names: Map<string, string>): string[] {
  const lines = [
    `Fichas: ${num(p.fvs_abertas)} abertas (iniciadas ${p.dia_inicio ? 'no período' : 'até hoje'}), ${num(p.fvs_fechadas)} fechadas (assinadas).`,
    `- Em preenchimento: ${num(p.fvs_em_andamento)} — ${num(p.fvs_em_andamento_vencidas)} vencidas, ${num(p.fvs_em_andamento_vencem)} vencem em breve, ${num(p.fvs_em_andamento_no_prazo)} no prazo, ${num(p.fvs_em_andamento_sem_liberacao)} sem data de liberação.`,
    `- Preenchidas, aguardando assinatura: ${num(p.fvs_aguardando)} — ${num(p.fvs_aguardando_vencidas)} vencidas, ${num(p.fvs_aguardando_vencem)} vencem em breve, ${num(p.fvs_aguardando_no_prazo)} no prazo, ${num(p.fvs_aguardando_sem_liberacao)} sem data de liberação.`,
    `NCs: ${num(p.ncs_abertas)} registradas, ${num(p.ncs_resolvidas)} resolvidas. Em aberto: ${num(p.ncs_em_aberto)} (${num(p.ncs_em_aberto_graves)} graves) — ${num(p.ncs_vencidas)} vencidas, ${num(p.ncs_vencem_7)} vencem em 7 dias, ${num(p.ncs_no_prazo)} no prazo, ${num(p.ncs_sem_prazo)} sem prazo${p.nc_primeira_a_vencer ? `; prazo mais antigo entre as abertas: ${day(p.nc_primeira_a_vencer)}` : ''}.`,
    num(p.prazo_medio_den)
      ? `- Prazo médio para resolver: ${decimal(num(p.prazo_medio_soma_dias) / num(p.prazo_medio_den))} dias (${plural(num(p.prazo_medio_den), 'NC resolvida', 'NCs resolvidas')}).`
      : '- Prazo médio para resolver: nenhuma NC resolvida no período.',
    `- NCs resolvidas no prazo: ${num(p.prazo_num)} (base do indicador: ${num(p.prazo_den)}, das quais ${num(p.prazo_abertas)} ainda abertas).`,
    `- Risco assumido (concessões ÷ NCs encerradas): ${num(p.ra_num)} de ${num(p.ra_den)} (${percent(num(p.ra_num), num(p.ra_den))}).`,
    `- Serviços com quebra iminente: ${num(p.servicos_quebra_iminente)}.`,
  ];
  const byContractor = Object.entries(p.ncs_em_aberto_por_responsavel ?? {})
    .map(([id, n]) => [names.get(id) ?? `empreiteiro sem nome (${id.slice(0, 8)})`, num(n)] as [string, number])
    .sort((a, b) => b[1] - a[1] || compareText(a[0], b[0]));
  const groups = groupsLine('NCs em aberto por empreiteiro', byContractor);
  if (groups) lines.push(groups);
  return lines;
}

function summaryReport(read: Extract<FvsRead, { status: 'ok' }>): string {
  const lines = [header(read, 'resumo')];
  if (read.painel) lines.push(...panelLines(read.painel, contractorNames(read.fichas)));
  else lines.push('Painel: a FVS não devolveu o painel desta obra.');
  const audits = sortedAudits(read.pqt);
  if (!audits.length) lines.push('Auditoria PQT: nenhuma registrada nesta obra.');
  else {
    lines.push(`Auditoria PQT: ${audits.slice(0, 2).map(auditLine).join(' | ')}.`);
    if (!audits.some(a => a.finalizada_em)) lines.push('- Nenhuma auditoria PQT desta obra foi encerrada ainda.');
  }
  return lines.join('\n');
}

/** "Todas": uma linha por obra. */
function compactLine(entryName: string, read: FvsRead): string {
  if (read.status !== 'ok') return `${entryName}: ${unreadMessage(read)}`;
  const p = read.painel;
  const audit = sortedAudits(read.pqt)[0];
  const parts = p
    ? [
        `em preenchimento ${num(p.fvs_em_andamento)} (${num(p.fvs_em_andamento_vencidas)} vencidas, ${num(p.fvs_em_andamento_sem_liberacao)} sem liberação)`,
        `aguardando assinatura ${num(p.fvs_aguardando)}`,
        `assinadas ${num(p.fvs_fechadas)}`,
        `NCs em aberto ${num(p.ncs_em_aberto)} (${num(p.ncs_em_aberto_graves)} graves, ${num(p.ncs_vencidas)} vencidas)`,
        num(p.prazo_medio_den)
          ? `prazo médio para resolver ${decimal(num(p.prazo_medio_soma_dias) / num(p.prazo_medio_den))} dias`
          : 'nenhuma NC resolvida',
      ]
    : ['sem painel'];
  if (audit)
    parts.push(
      `PQT ${monthLabel(audit.mes_referencia)} ${audit.nota_pqt !== null && audit.nota_pqt !== undefined ? `nota ${decimal(audit.nota_pqt)}` : 'sem nota'}`,
    );
  return `${entryName} (na FVS: ${read.work.nome}): ${parts.join(' · ')}.`;
}

// ─── Fichas ─────────────────────────────────────────────────────────────────────

function sheetMatches(f: FvsSheet, situacao: string): boolean {
  switch (situacao) {
    case 'em_andamento':
      return f.status !== 'assinada';
    case 'vencidas':
      return f.status !== 'assinada' && f.situacao === 'vencida';
    case 'sem_liberacao':
      return f.situacao === 'sem_liberacao' || f.situacao === 'assinada_sem_liberacao';
    case 'aguardando':
      return f.status === 'preenchida';
    case 'assinadas':
      return f.status === 'assinada';
    default:
      return true;
  }
}
function sheetsReport(read: Extract<FvsRead, { status: 'ok' }>, input: FvsInput, today: string): string {
  const situacao = input.situacao ?? DEFAULT_SITUATION.fichas;
  const path = fvsLocalPath(read.locais ?? []);
  const all = read.fichas ?? [];
  const chosen = all
    .filter(f => sheetMatches(f, situacao))
    .filter(f => matches(input.busca, path(f.local_id), f.ficha_codigo, f.ficha_nome, f.empreiteiro_nome));
  const lines = [header(read, `fichas (${situacao.replace(/_/g, ' ')})`)];
  lines.push(
    `Fichas abertas ${read.request.de ? 'no período' : 'até hoje'}: ${all.length} — ${all.filter(f => f.status === 'em_preenchimento').length} em preenchimento, ${all.filter(f => f.status === 'preenchida').length} aguardando assinatura, ${all.filter(f => f.status === 'assinada').length} assinadas.`,
  );
  lines.push(`Na seleção${input.busca ? ` (busca "${input.busca}")` : ''}: ${plural(chosen.length, 'ficha', 'fichas')}.`);
  if (!chosen.length) return lines.join('\n');
  for (const line of [
    groupsLine(
      'Por situação',
      countBy(chosen, f => fvsSheetSituationLabel(f.situacao) || fvsSheetStatusLabel(f.status)),
    ),
    groupsLine(
      'Por empreiteiro',
      countBy(chosen, f => f.empreiteiro_nome?.trim() || 'sem empreiteiro'),
    ),
    groupsLine(
      'Por serviço',
      countBy(chosen, f => f.ficha_nome?.trim() || 'sem nome'),
    ),
  ])
    if (line) lines.push(line);
  // Vencidas primeiro (pelo vencimento mais antigo), depois as mais recentes.
  const sorted = [...chosen].sort((a, b) => {
    const late = Number(b.situacao === 'vencida') - Number(a.situacao === 'vencida');
    if (late) return late;
    if (a.situacao === 'vencida') return compareText(a.vencimento ?? '', b.vencimento ?? '');
    return compareText(b.assinado_em ?? b.data_ref ?? '', a.assinado_em ?? a.data_ref ?? '');
  });
  lines.push('Fichas (serviço | local | empreiteiro | situação | liberação e vencimento | assinatura):');
  pushList(
    lines,
    sorted.map(f => {
      const late =
        f.status !== 'assinada' && f.vencimento && f.vencimento < today ? ` (vencida há ${daysFrom(f.vencimento, today)} dias)` : '';
      return [
        `- ${sheetService(f)}`,
        path(f.local_id) || 'local não identificado',
        f.empreiteiro_nome?.trim() || 'sem empreiteiro',
        [fvsSheetStatusLabel(f.status), fvsSheetSituationLabel(f.situacao)].filter(Boolean).join(' · '),
        f.data_liberacao ? `liberação ${day(f.data_liberacao)}, vencimento ${day(f.vencimento)}${late}` : 'sem data de liberação',
        f.assinado_em ? `assinada em ${day(f.assinado_em)}` : 'não assinada',
      ].join(' | ');
    }),
    input.limite,
    'filtre por situação ou busca',
  );
  return lines.join('\n');
}

// ─── NCs ────────────────────────────────────────────────────────────────────────

function ncMatches(nc: FvsNc, situacao: string, today: string): boolean {
  switch (situacao) {
    case 'abertas':
      return fvsNcOpen(nc);
    case 'vencidas':
      return fvsNcOpen(nc) && !!nc.data_prazo && nc.data_prazo < today;
    case 'graves':
      return fvsNcOpen(nc) && nc.severidade === 'grave';
    case 'encerradas':
      return fvsNcClosed(nc);
    case 'canceladas':
      return nc.status === 'cancelada';
    default:
      return true;
  }
}
const SEVERITY_RANK: Record<string, number> = { grave: 0, media: 1, leve: 2 };

/** A programação das NCs no curto prazo da obra (10/12/2026): por id da NC, as linhas que a programam (`ncScheduleOf`)
 * e o número da semana da obra; ou a leitura indisponível. */
export type FvsNcPlanning =
  | { status: 'ok'; schedule: ReadonlyMap<string, readonly NcSchedule[]>; weekNumber: (weekStart: string) => number }
  | { status: 'unavailable' };

/** A linha do cabeçalho sobre a programação no curto prazo: quantas da seleção têm linha e o Status da mais recente. */
function planningLine(chosen: readonly FvsNc[], planning: FvsNcPlanning): string {
  if (planning.status !== 'ok')
    return 'Programação no curto prazo (1.3): indisponível agora (não foi possível ler a planilha da obra); não diga se as NCs estão programadas.';
  const lasts = chosen.flatMap(nc => planning.schedule.get(nc.id)?.at(-1) ?? []);
  if (!lasts.length) return 'Programação no curto prazo (1.3): nenhuma NC da seleção tem linha na planilha da obra.';
  const done = lasts.filter(entry => entry.fulfilled === true).length;
  const missed = lasts.filter(entry => entry.fulfilled === false).length;
  const pending = lasts.length - done - missed;
  return `Programação no curto prazo (1.3): ${plural(lasts.length, 'NC da seleção tem', 'NCs da seleção têm')} linha na planilha da obra; na semana mais recente de cada uma, ${done} Sim, ${missed} Não e ${pending} sem apontamento. NC sem "programada na semana" não está na planilha.`;
}

function ncsReport(read: Extract<FvsRead, { status: 'ok' }>, input: FvsInput, today: string, planning?: FvsNcPlanning): string {
  const situacao = input.situacao ?? DEFAULT_SITUATION.ncs;
  const path = fvsLocalPath(read.locais ?? []);
  const names = contractorNames(read.fichas);
  const sheets = new Map((read.fichas ?? []).map(f => [f.ficha_id, f]));
  const service = (nc: FvsNc) => {
    const sheet = nc.ficha_id ? sheets.get(nc.ficha_id) : undefined;
    return (nc.servico ?? '').trim() || (sheet ? sheetService(sheet) : '');
  };
  // Quem corrige (empreiteiro_id da consulta); sem empreiteiro, a ATR ou o nome digitado na FVS.
  const contractor = (nc: FvsNc) => {
    const sheet = nc.ficha_id ? sheets.get(nc.ficha_id) : undefined;
    const who = fvsNcContractor(nc, sheet, names).name;
    if (who) return who;
    const other = fvsNcOtherResponsible(nc);
    return other ? `sem empreiteiro (responsável: ${other})` : '';
  };
  // As NCs que a FVS esconde das telas dela (nas_leituras_da_fvs = false) também ficam fora daqui.
  const all = (read.ncs ?? []).filter(fvsNcVisible);
  const open = all.filter(fvsNcOpen);
  const correcting = open.filter(nc => nc.status === 'em_correcao').length;
  const chosen = all
    .filter(nc => ncMatches(nc, situacao, today))
    .filter(nc => matches(input.busca, path(nc.local_id), service(nc), contractor(nc), nc.descricao));
  const lines = [header(read, `NCs (${situacao})`)];
  lines.push(
    `NCs ${read.request.de ? 'abertas no período' : 'registradas até hoje'}: ${all.length} — ${open.length} abertas (${correcting ? `${correcting} delas em correção, ` : ''}${open.filter(nc => nc.severidade === 'grave').length} graves, ${open.filter(nc => nc.data_prazo && nc.data_prazo < today).length} vencidas), ${all.filter(nc => fvsNcStatusLabel(nc) === 'resolvida').length} resolvidas, ${all.filter(nc => nc.tipo_encerramento === 'concessao' || nc.status === 'fechada').length} por concessão, ${all.filter(nc => nc.status === 'cancelada').length} canceladas.`,
  );
  lines.push(`Na seleção${input.busca ? ` (busca "${input.busca}")` : ''}: ${plural(chosen.length, 'NC', 'NCs')}.`);
  if (!chosen.length) return lines.join('\n');
  if (planning) lines.push(planningLine(chosen, planning));
  const scheduled = (nc: FvsNc) => (planning?.status === 'ok' ? ncScheduleText(planning.schedule.get(nc.id), planning.weekNumber) : '');
  for (const line of [
    groupsLine(
      'Por severidade',
      countBy(chosen, nc => fvsSeverityLabel(nc.severidade)),
    ),
    groupsLine(
      'Por empreiteiro',
      countBy(chosen, nc => contractor(nc) || 'sem empreiteiro'),
    ),
    groupsLine(
      'Por serviço',
      countBy(chosen, nc => service(nc) || 'sem ficha ligada'),
    ),
    groupsLine(
      'Por origem',
      countBy(chosen, nc => fvsOriginLabel(nc.origem) || 'sem origem'),
    ),
    groupsLine(
      'Por tipo',
      countBy(
        chosen.filter(nc => fvsNcKind(nc)),
        nc => (fvsNcKind(nc) === 'apontamento' ? 'apontamento da Terminalização' : 'NC de ficha'),
      ),
    ),
  ])
    if (line) lines.push(line);
  // Abertas: prazo mais antigo e mais graves primeiro; as demais, as mais recentes.
  const sorted = [...chosen].sort((a, b) => {
    const openFirst = Number(fvsNcOpen(b)) - Number(fvsNcOpen(a));
    if (openFirst) return openFirst;
    if (fvsNcOpen(a)) {
      const due = compareText(a.data_prazo ?? '9999', b.data_prazo ?? '9999');
      if (due) return due;
      return (SEVERITY_RANK[a.severidade ?? ''] ?? 3) - (SEVERITY_RANK[b.severidade ?? ''] ?? 3);
    }
    return compareText(b.data_encerramento ?? b.data_abertura ?? '', a.data_encerramento ?? a.data_abertura ?? '');
  });
  lines.push(
    `NCs (número | severidade | local | serviço | empreiteiro | descrição | abertura e prazo | situação | origem${planning?.status === 'ok' ? ' | curto prazo, só as programadas' : ''}):`,
  );
  pushList(
    lines,
    sorted.map(nc => {
      const due = nc.data_prazo
        ? `prazo ${day(nc.data_prazo)}${fvsNcOpen(nc) && nc.data_prazo < today ? ` (vencida há ${daysFrom(nc.data_prazo, today)} dias)` : ''}`
        : 'sem prazo';
      return [
        `- ${nc.numero !== null && nc.numero !== undefined ? `NC nº ${nc.numero}` : 'NC sem nº'}`,
        fvsSeverityLabel(nc.severidade),
        path(nc.local_id) || 'local não identificado',
        service(nc) || 'sem ficha ligada',
        contractor(nc) || 'sem empreiteiro',
        cut((nc.descricao ?? '').replace(/\s+/g, ' ').trim() || 'sem descrição', DESCRIPTION_CHARS),
        `aberta em ${day(nc.data_abertura)}, ${due}`,
        `${fvsNcStatusLabel(nc)}${nc.data_encerramento ? ` em ${day(nc.data_encerramento)}` : ''}`,
        fvsOriginLabel(nc.origem) || 'sem origem',
        scheduled(nc),
      ]
        .filter(Boolean)
        .join(' | ');
    }),
    input.limite,
    'filtre por situação, busca ou período',
  );
  return lines.join('\n');
}

// ─── Liberações ─────────────────────────────────────────────────────────────────

const PENDING = new Set(['atrasada', 'no_prazo', 'vence']);
function releaseMatches(r: FvsRelease, situacao: string): boolean {
  switch (situacao) {
    case 'pendentes':
      return PENDING.has(r.situacao);
    case 'atrasadas':
      return r.situacao === 'atrasada';
    case 'sem_liberacao':
      return r.situacao === 'sem_liberacao';
    case 'concluidas':
      return r.situacao.startsWith('concluida');
    default:
      return true;
  }
}
function releasesReport(read: Extract<FvsRead, { status: 'ok' }>, input: FvsInput): string {
  const situacao = input.situacao ?? DEFAULT_SITUATION.liberacoes;
  const path = fvsLocalPath(read.locais ?? []);
  const where = (r: FvsRelease) => path(r.local_id) || r.local_nome?.trim() || 'local não identificado';
  const service = (r: FvsRelease) => [r.codigo, r.servico].filter(Boolean).join(' ') || 'serviço sem nome';
  const period = input.releasePeriod;
  const all = (read.liberacoes ?? []).filter(
    r => !period || (!!r.data_liberacao && r.data_liberacao >= period.de && r.data_liberacao <= period.ate),
  );
  const chosen = all.filter(r => releaseMatches(r, situacao)).filter(r => matches(input.busca, where(r), r.codigo, r.servico));
  const lines = [header(read, `liberações (${situacao.replace(/_/g, ' ')})`)];
  if (period) lines.push(`Liberadas de ${dmy(period.de)} a ${dmy(period.ate)} (pela data de liberação).`);
  const dated = all.filter(r => r.data_liberacao);
  lines.push(
    `Pares local × serviço: ${all.length} — ${dated.length} com data de liberação (${dated.filter(r => r.fonte === 'manual').length} digitadas na FVS), ${all.length - dated.length} sem data.`,
  );
  const bySituation = groupsLine(
    'Por situação',
    countBy(all, r => fvsReleaseSituationLabel(r.situacao)),
  );
  if (bySituation) lines.push(bySituation);
  lines.push(`Na seleção${input.busca ? ` (busca "${input.busca}")` : ''}: ${plural(chosen.length, 'par', 'pares')}.`);
  if (!chosen.length) return lines.join('\n');
  const byService = groupsLine(
    'Por serviço',
    countBy(chosen, r => r.servico?.trim() || 'sem nome'),
  );
  if (byService) lines.push(byService);
  // Atrasadas primeiro, pelo vencimento mais antigo; depois pela data de liberação e pelo local.
  const sorted = [...chosen].sort(
    (a, b) =>
      Number(b.situacao === 'atrasada') - Number(a.situacao === 'atrasada') ||
      compareText(a.vencimento ?? a.data_liberacao ?? '9999', b.vencimento ?? b.data_liberacao ?? '9999') ||
      compareText(where(a), where(b)),
  );
  lines.push('Pares (local | serviço | liberação | vencimento e meta | ficha assinada | situação):');
  pushList(
    lines,
    sorted.map(r =>
      [
        `- ${where(r)}`,
        service(r),
        r.data_liberacao
          ? `liberado em ${day(r.data_liberacao)}${r.fonte ? ` (${r.fonte === 'manual' ? 'digitada na FVS' : r.fonte})` : ''}`
          : 'sem data de liberação',
        r.vencimento
          ? `vence ${day(r.vencimento)} (meta ${plural(num(r.meta_dias), 'dia', 'dias')})`
          : r.meta_dias
            ? `meta ${plural(r.meta_dias, 'dia', 'dias')}`
            : 'sem meta',
        r.data_assinatura
          ? `assinada em ${day(r.data_assinatura)}${r.dias_para_fvs !== null ? `, ${plural(r.dias_para_fvs, 'dia', 'dias')} depois` : ''}`
          : r.data_liberacao && r.dias_para_fvs !== null
            ? `sem ficha assinada há ${plural(r.dias_para_fvs, 'dia', 'dias')}`
            : 'sem ficha assinada',
        fvsReleaseSituationLabel(r.situacao),
      ].join(' | '),
    ),
    input.limite,
    'filtre por situação, busca ou período',
  );
  return lines.join('\n');
}

// ─── Evolução e PQT ─────────────────────────────────────────────────────────────

function evolutionReport(read: Extract<FvsRead, { status: 'ok' }>): string {
  const lines = [header(read, 'evolução mês a mês')];
  const months = [...(read.evolucao ?? [])].sort((a, b) => compareText(a.mes, b.mes));
  if (!months.length) return [...lines, 'A FVS não devolveu nenhum mês para este período.'].join('\n');
  const line = (m: FvsMonth) =>
    [
      `- ${monthLabel(m.mes)}${m.parcial ? ' (mês em curso, parcial)' : ''}: ${plural(num(m.fvs_assinadas), 'ficha assinada', 'fichas assinadas')}`,
      `NCs abertas ${num(m.ncs_abertas)} (${num(m.ncs_graves_abertas)} graves), resolvidas ${num(m.ncs_resolvidas)}, encerradas ${num(m.ncs_encerradas)} (${num(m.ncs_encerradas_concessao)} por concessão)`,
      `itens inspecionados ${num(m.itens_inspecionados)} de ${num(m.itens_total)} (${percent(num(m.itens_inspecionados), num(m.itens_total))})`,
      `ponta a ponta pelo engenheiro ${num(m.pp_engenheiro)} de ${num(m.pp_elegiveis)}`,
      `no fim do mês: em preenchimento ${num(m.fvs_em_andamento_fim)} (${num(m.fvs_vencidas_fim)} vencidas), aguardando assinatura ${num(m.fvs_aguardando_fim)}, locais com ficha ${num(m.locais_com_ficha_fim)} de ${num(m.locais_previstos_fim)} previstos (${percent(num(m.locais_com_ficha_fim), num(m.locais_previstos_fim))}; assinados ${num(m.locais_assinados_fim)}), NCs em aberto ${num(m.ncs_em_aberto_fim)} (${num(m.ncs_graves_fim)} graves, ${num(m.ncs_vencidas_fim)} vencidas)${m.nc_mais_antiga_fim ? `, NC aberta mais antiga de ${day(m.nc_mais_antiga_fim)}` : ''}${m.motivo_sem_estoque ? ` (${m.motivo_sem_estoque})` : ''}`,
    ].join(' · ');
  lines.push(...months.map(line));
  return lines.join('\n');
}
function auditReport(read: Extract<FvsRead, { status: 'ok' }>): string {
  const lines = [header(read, 'auditoria PQT')];
  const audits = sortedAudits(read.pqt);
  if (!audits.length) return [...lines, 'Nenhuma auditoria PQT registrada nesta obra.'].join('\n');
  for (const audit of audits) {
    lines.push(`- ${auditLine(audit)}`);
    lines.push(...indicatorLines(audit));
  }
  if (!audits.some(a => a.finalizada_em))
    lines.push('Nenhuma auditoria desta obra foi encerrada ainda: a nota e os indicadores saem depois do "Encerrar e assinar" na FVS.');
  return lines.join('\n');
}

// ─── Relatório ──────────────────────────────────────────────────────────────────

/** O motivo de não haver dado, em português, para a Claudia repassar. */
export function unreadMessage(read: Exclude<FvsRead, { status: 'ok' }>): string {
  switch (read.status) {
    case 'unconfigured':
      return 'A consulta da FVS ainda não está configurada no servidor do Obra 360 (falta a chave de acesso). Avise o administrador do servidor.';
    case 'unmatched':
      return 'esta obra não tem obra correspondente na FVS (nem pela sigla, nem pelo nome).';
    case 'error':
      return `a FVS não respondeu: ${read.message}`;
  }
}

/** Para a despachante: uma obra = o detalhe do foco; "todas" = o resumo de cada obra. `planning`: a programação das
 * NCs no curto prazo da obra, só no foco "ncs" de uma obra (sem ela, o texto não fala de programação). */
export function fvsReport(
  entries: ModuleReportEntry<FvsRead>[],
  input: Record<string, unknown>,
  today: string,
  planning?: FvsNcPlanning,
): string {
  const parsed = parseFvsInput(input, today);
  if (!parsed.ok) return parsed.error;
  const value = parsed.value;
  if (entries.length === 1) {
    const read = entries[0].data;
    if (read.status !== 'ok') {
      const reason = unreadMessage(read);
      return read.status === 'unconfigured' ? reason : `Sem leitura da FVS: ${reason}`;
    }
    // O foco é o da leitura: com "todas" e uma obra só, o carregador leu o resumo, qualquer que fosse o foco pedido.
    switch (read.request.foco) {
      case 'fichas':
        return sheetsReport(read, value, today);
      case 'ncs':
        return ncsReport(read, value, today, planning);
      case 'liberacoes':
        return releasesReport(read, value);
      case 'evolucao':
        return evolutionReport(read);
      case 'pqt':
        return auditReport(read);
      default:
        return summaryReport(read);
    }
  }
  // A chave falta para todas as obras ao mesmo tempo: uma frase só.
  if (entries.length && entries.every(e => e.data.status === 'unconfigured')) return unreadMessage({ status: 'unconfigured' });
  const first = entries.find(e => e.data.status === 'ok')?.data as Extract<FvsRead, { status: 'ok' }> | undefined;
  const lines = [
    `FVS · resumo de cada obra${first ? ` · lido às ${moment(first.readAt)}` : ''}${first ? periodLabel(first.request) : ''} (o detalhe de fichas, NCs, liberações, evolução e PQT é de uma obra por vez):`,
  ];
  for (const entry of [...entries].sort((a, b) => compareText(a.workName, b.workName)))
    lines.push(`- ${compactLine(entry.workName, entry.data)}`);
  return lines.join('\n');
}
