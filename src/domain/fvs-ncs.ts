import { fvsLocalPath, fvsNcStatusLabel, type FvsNc, type FvsRead, type FvsSheet } from './fvs';
import { cnpjDigits, companyForHub, type ContractorLink, type ContractorVia } from './hub-contractors';
import type { WeeklyCommitment } from './entities';
import { addDays } from './validation';

/** NCs da FVS na semana do curto prazo (09/12/2026, etapa 1 da proposta enviada ao Thiago e ao Wissner).
 *
 * O painel "NCs da FVS" da planilha da semana lista as não conformidades abertas da obra, agrupadas por empreiteiro,
 * e o planejador leva as marcadas para a semana analisada: cada NC vira uma linha comum da planilha, com o id da NC
 * guardado em `WeeklyCommitment.fvsNcId`. O Obra 360 só LÊ a FVS (consulta `fvs-consulta-obra360`, chave no
 * servidor); quem encerra a NC é a FVS, com foto do depois e assinatura. Aqui ficam o formato que a rota
 * `GET /api/curto-prazo/ncs` devolve e as regras puras: montar as NCs a partir da leitura, agrupar por empreiteiro
 * casando com o cadastro da obra, o nome da linha, as marcas "na semana N" e a situação lida da FVS numa linha ligada.
 *
 * Etapa 2 (10/12/2026): o empreiteiro da NC é o do cadastro único do Hub (o mesmo id na FVS, no portal do SST e no
 * Auditor). A empresa da linha é a ligada a esse id em Configurações da obra (`work_contractors`, "pelo portal");
 * sem ligação, a que casa pelo nome (`histogramCompany`, "pelo nome"); senão o nome do Hub ("fora do cadastro"). */

// ─── O que a rota devolve ───────────────────────────────────────────────────────

/** Uma NC aberta, como o painel mostra. */
export interface FvsNcItem {
  id: string;
  numero: number | null;
  descricao: string;
  /** grave, media, leve ou vazio. */
  severidade: string | null;
  dataAbertura: string | null;
  dataPrazo: string | null;
  /** Caminho do local na árvore da FVS ("PAV 05 › AP 503"); vazio quando a NC não tem local. */
  local: string;
  fichaCodigo: string | null;
  servico: string | null;
  /** O empreiteiro da resolução, se a FVS tiver um; senão o da ficha. É o id do cadastro único do Hub. Vazio = sem
   * empreiteiro. */
  contractorId: string | null;
  contractorName: string;
  /** CNPJ do empreiteiro (só dígitos), quando a consulta traz. */
  contractorCnpj: string | null;
  /** NC de ficha ou apontamento (vistoria avulsa da Terminalização), quando a consulta traz. */
  tipo: NcKind | null;
  origem: string | null;
}
export type NcKind = 'ficha' | 'apontamento';
/** Uma NC que não está mais aberta (resolvida, encerrada por concessão ou cancelada): só o que a linha ligada precisa. */
export interface FvsNcClosed {
  id: string;
  numero: number | null;
  status: string;
  tipoEncerramento: string | null;
  dataEncerramento: string | null;
  /** Quem resolveu, quando a consulta traz o nome. */
  resolvedBy: string | null;
}
export type FvsNcsResponse =
  | {
      available: true;
      readAt: string;
      fvsWork: string;
      open: FvsNcItem[];
      closed: FvsNcClosed[];
      /** Empresas da obra ligadas ao Hub (etapa 2); vazio sem a migração 0074 ou sem ligação. */
      links: ContractorLink[];
    }
  | { available: false; reason: 'unconfigured' | 'unmatched' | 'error'; message: string };

export const FVS_NCS_MESSAGES = {
  unconfigured: 'A leitura da FVS não está configurada neste servidor (falta a chave da consulta).',
  unmatched: 'Esta obra não foi encontrada na FVS.',
} as const;

const clean = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

/** Nome e CNPJ de cada empreiteiro pelo id: os que a própria NC traz (desde 10/12/2026) e, para as NCs sem nome, os
 * das fichas. */
function contractorDirectory(ncs: readonly FvsNc[], fichas: readonly FvsSheet[] | undefined) {
  const names = new Map<string, string>();
  const cnpjs = new Map<string, string>();
  const put = (id: string | null | undefined, name: string | null | undefined, cnpj?: string | null) => {
    if (!id) return;
    if (name && !names.has(id)) names.set(id, clean(name));
    const digits = cnpjDigits(cnpj ?? '');
    if (digits && !cnpjs.has(id)) cnpjs.set(id, digits);
  };
  for (const nc of ncs) {
    put(nc.empreiteiro_resolucao_id, nc.empreiteiro_resolucao_nome, nc.empreiteiro_resolucao_cnpj);
    put(nc.empreiteiro_id, nc.empreiteiro_nome, nc.empreiteiro_cnpj);
    put(nc.empreiteiro_ficha_id, nc.empreiteiro_ficha_nome, nc.empreiteiro_ficha_cnpj);
  }
  for (const f of fichas ?? []) put(f.empreiteiro_id, f.empreiteiro_nome);
  return { names, cnpjs };
}

/** "ficha" ou "apontamento" pelo tipo da consulta; nulo quando não veio ou não se reconhece. */
export function ncKind(tipo: string | null | undefined): NcKind | null {
  const text = clean(tipo).toLowerCase();
  if (!text) return null;
  if (text.includes('apont')) return 'apontamento';
  if (text.includes('ficha') || text === 'nc' || text.includes('item')) return 'ficha';
  return null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** O nome de quem resolveu: o campo de nome, ou o campo genérico quando não é um id. */
const resolverName = (nc: FvsNc) => {
  const name = clean(nc.resolvido_por_nome) || clean(nc.resolvido_por);
  return name && !UUID.test(name) ? name : null;
};

/** As NCs da leitura (foco `ncs`: NCs, fichas e locais), separadas em abertas (com tudo que o painel mostra) e as
 * demais (compactas). O empreiteiro é o da resolução quando a FVS tem um; senão o da ficha da NC. */
export function fvsNcItems(read: Extract<FvsRead, { status: 'ok' }>): { open: FvsNcItem[]; closed: FvsNcClosed[] } {
  const { names, cnpjs } = contractorDirectory(read.ncs ?? [], read.fichas);
  const sheets = new Map((read.fichas ?? []).map(f => [f.ficha_id, f]));
  const path = fvsLocalPath(read.locais ?? []);
  const open: FvsNcItem[] = [];
  const closed: FvsNcClosed[] = [];
  for (const nc of read.ncs ?? []) {
    if (nc.status !== 'aberta') {
      closed.push({
        id: nc.id,
        numero: nc.numero,
        status: nc.status,
        tipoEncerramento: nc.tipo_encerramento,
        dataEncerramento: nc.data_encerramento,
        resolvedBy: resolverName(nc),
      });
      continue;
    }
    const sheet = nc.ficha_id ? sheets.get(nc.ficha_id) : undefined;
    const contractorId = nc.empreiteiro_resolucao_id || nc.empreiteiro_id || nc.empreiteiro_ficha_id || sheet?.empreiteiro_id || null;
    const contractorName = (contractorId && names.get(contractorId)) || clean(sheet?.empreiteiro_nome) || '';
    open.push({
      id: nc.id,
      numero: nc.numero,
      descricao: clean(nc.descricao),
      severidade: nc.severidade,
      dataAbertura: nc.data_abertura,
      dataPrazo: nc.data_prazo,
      local: path(nc.local_id) || clean(sheet ? path(sheet.local_id) : ''),
      fichaCodigo: clean(nc.ficha_codigo) || sheet?.ficha_codigo || null,
      servico: clean(nc.servico) || clean(sheet?.ficha_nome) || null,
      contractorId: contractorName ? contractorId : null,
      contractorName,
      contractorCnpj: contractorName && contractorId ? (cnpjs.get(contractorId) ?? null) : null,
      tipo: ncKind(nc.tipo),
      origem: nc.origem,
    });
  }
  const byNumber = (a: { numero: number | null }, b: { numero: number | null }) => (a.numero ?? 0) - (b.numero ?? 0);
  open.sort(byNumber);
  closed.sort(byNumber);
  return { open, closed };
}

// ─── Grupos por empreiteiro ─────────────────────────────────────────────────────

/** Chave do grupo das NCs sem empreiteiro: vai por último e não pode ser levado (o empreiteiro se define na FVS). */
export const NO_CONTRACTOR = '';
export const NO_CONTRACTOR_LABEL = 'Sem empreiteiro';

export interface FvsNcGroup {
  /** O id do empreiteiro na FVS, ou `NO_CONTRACTOR`. */
  key: string;
  /** O nome como a FVS escreve. */
  fvsName: string;
  /** A empresa como a planilha escreve: a ligada ao id do Hub, a do cadastro que casa pelo nome, ou o nome da FVS. */
  company: string;
  /** A empresa está no cadastro "Empreiteiros e equipes" da obra (ou é mão de obra própria). */
  registered: boolean;
  /** Como a empresa foi achada: pela ligação ao Hub, pelo nome ou não achada. Nulo no grupo "Sem empreiteiro". */
  via: ContractorVia | null;
  /** CNPJ do empreiteiro (da NC ou da ligação), só dígitos. */
  cnpj: string | null;
  items: FvsNcItem[];
  counts: { open: number; grave: number; overdue: number };
}

export const ncOverdue = (item: Pick<FvsNcItem, 'dataPrazo'>, today: string) => !!item.dataPrazo && item.dataPrazo < today;
export const ncGrave = (item: Pick<FvsNcItem, 'severidade'>) => item.severidade === 'grave';

/** Os grupos do painel: um por empreiteiro (id do Hub), do que tem mais NC aberta para o que tem menos (empate pelo
 * nome), com "Sem empreiteiro" no fim. A empresa de cada grupo sai de `companyForHub`: a ligada ao id em
 * Configurações; senão a do cadastro que casa pelo nome ("GMO CONSTRUCAO CIVIL EIRELI" = "GMO"); senão o nome. */
export function groupNcsByContractor(
  items: readonly FvsNcItem[],
  registeredCompanies: readonly string[],
  today: string,
  links: readonly ContractorLink[] = [],
): FvsNcGroup[] {
  const groups = new Map<string, FvsNcGroup>();
  for (const item of items) {
    const key = item.contractorName ? (item.contractorId ?? item.contractorName) : NO_CONTRACTOR;
    let group = groups.get(key);
    if (!group) {
      const fvsName = item.contractorName;
      const found = fvsName ? companyForHub(item.contractorId, fvsName, links, registeredCompanies) : null;
      group = {
        key,
        fvsName,
        company: found?.company ?? '',
        registered: !!found && found.via !== 'outside',
        via: found?.via ?? null,
        cnpj: item.contractorCnpj ?? found?.link?.cnpj ?? null,
        items: [],
        counts: { open: 0, grave: 0, overdue: 0 },
      };
      groups.set(key, group);
    }
    group.items.push(item);
    group.counts.open++;
    if (ncGrave(item)) group.counts.grave++;
    if (ncOverdue(item, today)) group.counts.overdue++;
  }
  const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
  return [...groups.values()].sort((a, b) => {
    if ((a.key === NO_CONTRACTOR) !== (b.key === NO_CONTRACTOR)) return a.key === NO_CONTRACTOR ? 1 : -1;
    return b.counts.open - a.counts.open || collator.compare(a.company, b.company);
  });
}

// ─── Filtros do painel ──────────────────────────────────────────────────────────

export const NC_SITUATIONS = ['abertas', 'vencidas', 'graves', 'sem_empreiteiro'] as const;
export type NcSituation = (typeof NC_SITUATIONS)[number];
export const NC_SITUATION_LABELS: Record<NcSituation, string> = {
  abertas: 'Abertas',
  vencidas: 'Vencidas',
  graves: 'Graves',
  sem_empreiteiro: 'Sem empreiteiro',
};
export interface FvsNcFilter {
  situacao: NcSituation;
  /** O primeiro nível do caminho do local ("PAV 05"); vazio = todos. */
  pavimento?: string;
  busca?: string;
  /** NC de ficha ou apontamento; vazio = as duas. */
  tipo?: NcKind;
}

/** O primeiro nível do caminho do local ("PAV 05" de "PAV 05 › AP 503"); vazio sem local. */
export const ncPavimento = (item: Pick<FvsNcItem, 'local'>) => item.local.split(' › ')[0]?.trim() ?? '';

/** Os pavimentos presentes nas NCs, na ordem natural (PAV 02 antes de PAV 10). */
export function ncPavimentos(items: readonly FvsNcItem[]): string[] {
  const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
  return [...new Set(items.map(ncPavimento).filter(Boolean))].sort(collator.compare);
}

const searchKey = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function filterNcs(items: readonly FvsNcItem[], filter: FvsNcFilter, today: string): FvsNcItem[] {
  const term = searchKey(clean(filter.busca));
  return items.filter(item => {
    if (filter.situacao === 'vencidas' && !ncOverdue(item, today)) return false;
    if (filter.situacao === 'graves' && !ncGrave(item)) return false;
    if (filter.situacao === 'sem_empreiteiro' && item.contractorName) return false;
    if (filter.pavimento && ncPavimento(item) !== filter.pavimento) return false;
    if (filter.tipo && item.tipo !== filter.tipo) return false;
    if (
      term &&
      !searchKey(
        [item.descricao, item.local, item.servico ?? '', item.fichaCodigo ?? '', item.contractorName, String(item.numero ?? '')].join(' '),
      ).includes(term)
    )
      return false;
    return true;
  });
}

// ─── A linha que a NC vira ──────────────────────────────────────────────────────

/** Tamanho máximo do nome da linha: a descrição da NC pode ser um parágrafo. */
const NAME_LIMIT = 140;

/** "NC 12 · Rejunte do box incompleto (PAV 05 › AP 503)". Sem número, "NC · …"; sem local, sem parênteses. */
export function ncCommitmentName(item: Pick<FvsNcItem, 'numero' | 'descricao' | 'local'>): string {
  const head = item.numero === null || item.numero === undefined ? 'NC' : `NC ${item.numero}`;
  const place = item.local ? ` (${item.local})` : '';
  const room = Math.max(20, NAME_LIMIT - head.length - 3 - place.length);
  let text = clean(item.descricao) || 'não conformidade';
  if (text.length > room) text = `${text.slice(0, room - 1).trimEnd()}…`;
  return `${head} · ${text}${place}`;
}

export interface NcDraftOptions {
  weekStart: string;
  /** Padrão: a segunda-feira da semana. */
  startDate?: string;
  /** Padrão: o prazo da NC, se cair entre o início e o sábado da semana; senão o próprio início. */
  endDate?: string;
  teamId?: string | null;
  localId?: string | null;
}
export interface NcCommitmentDraft {
  name: string;
  supplier: string;
  startDate: string;
  endDate: string;
  teamId: string | null;
  localId: string | null;
  fvsNcId: string;
}

/** Os campos da linha nova a partir da NC e do grupo dela: o nome pela regra acima, a empresa na grafia do cadastro
 * e o período dentro da semana. A equipe e o local vêm de quem chama (o painel pergunta a equipe quando o
 * empreiteiro tem mais de uma; o local da LB só entra quando houver de-para). */
export function ncCommitmentDraft(item: FvsNcItem, group: Pick<FvsNcGroup, 'company'>, options: NcDraftOptions): NcCommitmentDraft {
  const startDate = options.startDate ?? options.weekStart;
  const saturday = addDays(options.weekStart, 5);
  const deadlineInWeek = item.dataPrazo && item.dataPrazo >= startDate && item.dataPrazo <= saturday ? item.dataPrazo : undefined;
  const endDate = options.endDate ?? deadlineInWeek ?? startDate;
  return {
    name: ncCommitmentName(item),
    supplier: group.company,
    startDate,
    endDate: endDate < startDate ? startDate : endDate,
    teamId: options.teamId ?? null,
    localId: options.localId ?? null,
    fvsNcId: item.id,
  };
}

// ─── Onde a NC está na planilha ─────────────────────────────────────────────────

export interface NcSchedule {
  weekStart: string;
  fulfilled?: boolean;
}

/** Por NC, as linhas da planilha que a programam, da semana mais antiga para a mais nova. */
export function ncScheduleOf(
  commitments: readonly Pick<WeeklyCommitment, 'fvsNcId' | 'weekStart' | 'fulfilled'>[],
): Map<string, NcSchedule[]> {
  const map = new Map<string, NcSchedule[]>();
  for (const row of commitments) {
    if (!row.fvsNcId) continue;
    const list = map.get(row.fvsNcId) ?? [];
    list.push({ weekStart: row.weekStart, fulfilled: row.fulfilled });
    map.set(row.fvsNcId, list);
  }
  for (const list of map.values()) list.sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  return map;
}

/** A NC já tem linha nesta semana: não se leva duas vezes para a mesma semana. */
export const ncInWeek = (entries: readonly NcSchedule[] | undefined, weekStart: string) => !!entries?.some(e => e.weekStart === weekStart);

export type NcScheduleTone = 'planned' | 'done' | 'missed';

/** A marca do painel pela linha mais recente: "na semana 49" (sem apontamento), "Sim na semana 48" ou "Não na
 * semana 48". Sem linha, nada. */
export function ncScheduleLabel(
  entries: readonly NcSchedule[] | undefined,
  weekNumber: (weekStart: string) => number,
): { tone: NcScheduleTone; label: string } | null {
  const last = entries?.at(-1);
  if (!last) return null;
  const week = weekNumber(last.weekStart);
  if (last.fulfilled === true) return { tone: 'done', label: `Sim na semana ${week}` };
  if (last.fulfilled === false) return { tone: 'missed', label: `Não na semana ${week}` };
  return { tone: 'planned', label: `na semana ${week}` };
}

// ─── A situação da FVS numa linha ligada ────────────────────────────────────────

export type NcLinkTone = 'open' | 'resolved' | 'concession' | 'cancelled' | 'unknown';

const dayMonth = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** O que a linha ligada a uma NC mostra ao lado do nome, pela leitura da FVS: aberta, resolvida em dd/mm, encerrada
 * por concessão ou cancelada. Sem leitura (FVS fora, chave ausente) ou NC desconhecida, só "NC da FVS". */
export function fvsNcLinkLabel(
  fvsNcId: string,
  response: FvsNcsResponse | undefined,
): { tone: NcLinkTone; label: string; suggestDone: boolean } {
  if (!response || !response.available) return { tone: 'unknown', label: 'NC da FVS', suggestDone: false };
  if (response.open.some(nc => nc.id === fvsNcId)) return { tone: 'open', label: 'NC aberta na FVS', suggestDone: false };
  const closed = response.closed.find(nc => nc.id === fvsNcId);
  if (!closed) return { tone: 'unknown', label: 'NC da FVS', suggestDone: false };
  const status = fvsNcStatusLabel({ status: closed.status, tipo_encerramento: closed.tipoEncerramento });
  if (closed.status === 'cancelada') return { tone: 'cancelled', label: 'NC cancelada na FVS', suggestDone: false };
  if (status.startsWith('encerrada por concessão'))
    return { tone: 'concession', label: 'NC encerrada por concessão na FVS', suggestDone: true };
  const when = closed.dataEncerramento ? ` em ${dayMonth(closed.dataEncerramento)}` : '';
  const who = closed.resolvedBy ? ` por ${closed.resolvedBy}` : '';
  return { tone: 'resolved', label: `NC resolvida na FVS${when}${who}`, suggestDone: true };
}

/** Rótulo curto da severidade para o painel. */
export const ncSeverityLabel = (severidade: string | null) =>
  severidade === 'grave' ? 'grave' : severidade === 'media' ? 'média' : severidade === 'leve' ? 'leve' : '';

/** Só para os testes e para quem monta a resposta: as NCs como a consulta devolve, sem transformação. */
export type { FvsNc };
