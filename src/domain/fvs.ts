import { nameKey } from './agent-briefing';

/** FVS (Ficha de Verificação de Serviço), 01/12/2026. É um sistema à parte, feito e mantido pelo Thiago (AIRON
 * Labs) no Hub de Engenharia, com o mesmo login do Portal; não foi trazido para dentro do Obra 360 (decisão do
 * e-mail "FVS dentro do Obra 360, como módulo…": mover código e banco seria refazer o app e arriscar histórico,
 * fotos, assinaturas e o preenchimento offline). O Obra 360 só LÊ, pela consulta `fvs-consulta-obra360` que o
 * Thiago publicou, e só para a Claudia geral.
 *
 * Aqui ficam os tipos das linhas como a consulta devolve (conferidos com a resposta real de 01/12/2026, não só
 * com o documento), os rótulos em português e as regras puras: ligação entre a obra do Obra 360 e a da FVS e o
 * caminho do local na árvore da FVS. */

/** Endereço da FVS para quem usa: o item do menu da obra abre aqui. */
export const FVS_URL = 'https://fvs.atrincorporadora.com.br';

// ─── Linhas da consulta ─────────────────────────────────────────────────────────

export interface FvsWork {
  id: string;
  nome: string;
  sigla: string | null;
  /** Vazio em todas as obras em 01/12/2026: a ligação cai na sigla e no nome. */
  sienge_building_id: number | null;
  fase: string | null;
  ativo: boolean;
  fvs_fora_do_painel?: boolean;
}
export interface FvsLocal {
  id: string;
  parent_id: string | null;
  /** Digitado à mão por obra: "Apartamento" e "APARTAMENTO", "BALANCIM" e "BALANCIN" são o mesmo nível. */
  nivel: string | null;
  nome: string;
  ordem: number | null;
  ativo: boolean;
}
/** Par local × serviço com a data de liberação (o "cronograma" da FVS). */
export interface FvsRelease {
  local_id: string;
  local_nome: string | null;
  ficha_modelo_id: string;
  codigo: string | null;
  servico: string | null;
  data_liberacao: string | null;
  /** "manual" (digitada na tela de cronograma da FVS) ou vazio. */
  fonte: string | null;
  data_assinatura: string | null;
  /** Dias da liberação até a assinatura, ou até hoje quando ainda não foi assinada. */
  dias_para_fvs: number | null;
  situacao: string;
  meta_dias: number | null;
  vencimento: string | null;
}
export interface FvsSheet {
  ficha_id: string;
  ficha_modelo_id: string | null;
  ficha_codigo: string | null;
  ficha_nome: string | null;
  local_id: string | null;
  empreiteiro_id: string | null;
  empreiteiro_nome: string | null;
  /** em_preenchimento, preenchida (aguardando a assinatura do engenheiro) ou assinada. */
  status: string;
  situacao: string | null;
  data_ref: string | null;
  data_liberacao: string | null;
  vencimento: string | null;
  assinado_em: string | null;
}
export interface FvsNc {
  id: string;
  numero: number | null;
  ficha_id: string | null;
  local_id: string | null;
  /** aberta, em_correcao, corrigida (resolvida), verificada (resolvida), fechada (concessão) ou cancelada (manual da
   * consulta, seção "NCs e empreiteiros", recebido em 10/12/2026). */
  status: string;
  severidade: string | null;
  descricao: string | null;
  origem: string | null;
  data_abertura: string | null;
  data_prazo: string | null;
  data_encerramento: string | null;
  tipo_encerramento: string | null;
  empreiteiro_resolucao_id: string | null;
  /* Campos de 10/12/2026 (etapa 2), conferidos em 11/12/2026 contra o manual da consulta (FVS-CONSULTA-OBRA360.md,
   * enviado pelo Thiago em 10/12). Opcionais: sem eles (leitura antiga), o empreiteiro e o serviço vêm das fichas. */
  /** Quem corrige: o responsável terceiro do cadastro ou, sem responsável, o empreiteiro da ficha (id do Hub). Vazio
   * quando o responsável é da ATR, quando é só um nome digitado ou quando não há ninguém. */
  empreiteiro_id?: string | null;
  empreiteiro_nome?: string | null;
  empreiteiro_cnpj?: string | null;
  /** O empreiteiro da ficha, mesmo que o responsável seja outro. Só o id. */
  empreiteiro_ficha_id?: string | null;
  /** `interno` (ATR) ou `terceiro`. */
  responsavel_tipo?: string | null;
  /** O nome, só quando o responsável foi digitado sem cadastro. */
  responsavel_nome?: string | null;
  /** Quem resolveu, gravado no encerramento. */
  empreiteiro_resolucao_nome?: string | null;
  empreiteiro_resolucao_cnpj?: string | null;
  item_id?: string | null;
  ficha_codigo?: string | null;
  servico?: string | null;
  /** `a` NC de ficha; `b` apontamento da Terminalização. */
  tipo_fvs?: string | null;
  /** `false` quando a NC não aparece nas telas da FVS (NC antiga de envio cuja ficha ainda não foi assinada). */
  nas_leituras_da_fvs?: boolean | null;
}
/** Os quadros do painel da FVS de uma obra. */
export interface FvsPanel {
  dia_inicio: string | null;
  dia_fim: string | null;
  fvs_abertas: number;
  fvs_fechadas: number;
  ncs_abertas: number;
  ncs_resolvidas: number;
  prazo_num: number;
  prazo_den: number;
  prazo_abertas: number;
  ra_num: number;
  ra_den: number;
  prazo_medio_soma_dias: number;
  prazo_medio_den: number;
  ncs_em_aberto: number;
  ncs_em_aberto_graves: number;
  ncs_vencidas: number;
  ncs_vencem_7: number;
  ncs_no_prazo: number;
  ncs_sem_prazo: number;
  nc_primeira_a_vencer: string | null;
  /** Chave: id do empreiteiro (o mesmo `empreiteiro_id` das fichas). */
  ncs_em_aberto_por_responsavel: Record<string, number> | null;
  fvs_em_andamento: number;
  fvs_em_andamento_vencidas: number;
  fvs_em_andamento_vencem: number;
  fvs_em_andamento_no_prazo: number;
  fvs_em_andamento_sem_liberacao: number;
  fvs_aguardando: number;
  fvs_aguardando_vencidas: number;
  fvs_aguardando_vencem: number;
  fvs_aguardando_no_prazo: number;
  fvs_aguardando_sem_liberacao: number;
  servicos_quebra_iminente: number;
}
/** Um mês da Evolução. Os campos "_fim" são o estoque no último dia do mês. */
export interface FvsMonth {
  mes: string;
  parcial: boolean;
  fvs_assinadas: number;
  ncs_abertas: number;
  ncs_resolvidas: number;
  ncs_graves_abertas: number;
  itens_total: number;
  itens_inspecionados: number;
  pp_elegiveis: number;
  pp_engenheiro: number;
  fvs_em_andamento_fim: number;
  fvs_aguardando_fim: number;
  fvs_vencidas_fim: number;
  locais_previstos_fim: number;
  locais_com_ficha_fim: number;
  locais_assinados_fim: number;
  ncs_em_aberto_fim: number;
  ncs_graves_fim: number;
  ncs_vencidas_fim: number;
  nc_mais_antiga_fim: string | null;
  motivo_sem_estoque: string | null;
  ncs_encerradas: number;
  ncs_encerradas_concessao: number;
}
export interface FvsAudit {
  id: string;
  mes_referencia: string;
  status: string;
  versao: number | null;
  nota_pqt: number | null;
  classificacao: string | null;
  /** Vazio em todas as auditorias em 01/12/2026 (nenhuma encerrada); lido de forma genérica. */
  indicadores: unknown[] | null;
  data_auditoria: string | null;
  auditor_nome: string | null;
  finalizada_em: string | null;
}

// ─── O que a Claudia pede e o que o servidor devolve ────────────────────────────

export const FVS_FOCI = ['resumo', 'fichas', 'ncs', 'liberacoes', 'evolucao', 'pqt'] as const;
export type FvsFocus = (typeof FVS_FOCI)[number];

export interface FvsRequest {
  foco: FvsFocus;
  /** AAAA-MM-DD, os dois ou nenhum (painel, fichas e NCs). A Evolução usa o mês (AAAA-MM) destas datas. */
  de?: string;
  ate?: string;
  /** "todas" as obras: só o painel e a auditoria PQT, sem fichas nem locais. */
  light?: boolean;
}

/** Resultado da leitura de uma obra. Os estados sem dado são devolvidos (e não lançados) para o relatório dizer o motivo. */
export type FvsRead =
  | {
      status: 'ok';
      work: FvsWork;
      request: FvsRequest;
      /** `gerado_em` da resposta mais recente. */
      readAt: string;
      painel?: FvsPanel;
      fichas?: FvsSheet[];
      ncs?: FvsNc[];
      liberacoes?: FvsRelease[];
      locais?: FvsLocal[];
      evolucao?: FvsMonth[];
      pqt?: FvsAudit[];
    }
  /** Falta FVS_OBRA360_TOKEN no servidor. */
  | { status: 'unconfigured' }
  /** A obra do Obra 360 não tem obra correspondente na FVS. */
  | { status: 'unmatched' }
  | { status: 'error'; message: string };

// ─── Ligação entre as obras ─────────────────────────────────────────────────────

export interface FvsWorkKey {
  name: string;
  code: string;
  siengeBuildingId?: number | null;
}

/** A obra da FVS que corresponde à do Obra 360: pelo empreendimento do Sienge, depois pela sigla, depois pelo nome
 * (sem acento nem caixa). Em 01/12/2026 a FVS não tinha o código do Sienge em nenhuma obra; a sigla ligou Atmos,
 * Blentt, Brizz, Essenza e Tauá, e o nome ligou a Mozine (MZN no Obra 360, MOZ na FVS), o Bioma e o Sonatta. Com mais
 * de uma candidata, vale a ativa. */
export function matchFvsWork(work: FvsWorkKey, list: readonly FvsWork[]): FvsWork | undefined {
  const pick = (found: FvsWork[]) => found.find(w => w.ativo) ?? found[0];
  if (work.siengeBuildingId) {
    const bySienge = list.filter(w => w.sienge_building_id === work.siengeBuildingId);
    if (bySienge.length) return pick(bySienge);
  }
  const code = nameKey(work.code);
  if (code) {
    const byCode = list.filter(w => !!w.sigla && nameKey(w.sigla) === code);
    if (byCode.length) return pick(byCode);
  }
  const name = nameKey(work.name);
  const byName = list.filter(w => nameKey(w.nome) === name);
  return byName.length ? pick(byName) : undefined;
}

// ─── Locais ─────────────────────────────────────────────────────────────────────

/** "PAV 02 › AP 201": o caminho do local na árvore da FVS. A raiz sai quando a obra tem uma só (no Blentt, "ÚNICA",
 * a torre única), porque não distingue nada. Local desconhecido devolve vazio. */
export function fvsLocalPath(locais: readonly FvsLocal[]): (id: string | null | undefined) => string {
  const byId = new Map(locais.map(l => [l.id, l]));
  const roots = locais.filter(l => !l.parent_id || !byId.has(l.parent_id));
  const dropRoot = roots.length === 1 ? roots[0].id : undefined;
  const cache = new Map<string, string>();
  return id => {
    if (!id) return '';
    const hit = cache.get(id);
    if (hit !== undefined) return hit;
    const names: string[] = [];
    const seen = new Set<string>();
    let current = byId.get(id);
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      if (current.id !== dropRoot || names.length === 0) names.push(current.nome.trim());
      current = current.parent_id ? byId.get(current.parent_id) : undefined;
    }
    const path = names.reverse().join(' › ');
    cache.set(id, path);
    return path;
  };
}

// ─── Rótulos ────────────────────────────────────────────────────────────────────

const humanize = (value: string | null | undefined) => (value ?? '').replace(/_/g, ' ').trim();

const SHEET_STATUS: Record<string, string> = {
  em_preenchimento: 'em preenchimento',
  preenchida: 'preenchida, aguardando assinatura',
  assinada: 'assinada',
};
const SHEET_SITUATION: Record<string, string> = {
  vencida: 'vencida',
  vence: 'vence em breve',
  no_prazo: 'no prazo',
  sem_liberacao: 'sem data de liberação',
  assinada_no_prazo: 'assinada no prazo',
  assinada_com_atraso: 'assinada com atraso',
  assinada_sem_liberacao: 'assinada sem data de liberação',
};
const RELEASE_SITUATION: Record<string, string> = {
  atrasada: 'atrasada (liberado e sem FVS assinada além da meta)',
  no_prazo: 'no prazo (liberado, dentro da meta)',
  vence: 'vence em breve',
  concluida_em_dia: 'concluída em dia',
  concluida_com_atraso: 'concluída com atraso',
  sem_liberacao: 'sem data de liberação',
};
const NC_SEVERITY: Record<string, string> = { grave: 'grave', media: 'média', leve: 'leve' };
const NC_ORIGIN: Record<string, string> = {
  envio: 'no envio da ficha',
  durante_servico: 'durante o serviço',
  virada: 'virada de 15/11/2026 (item não conforme convertido)',
};
const WORK_PHASE: Record<string, string> = { em_obra: 'em obra', entregue: 'entregue', nao_iniciada: 'não iniciada' };

export const fvsSheetStatusLabel = (status: string) => SHEET_STATUS[status] ?? humanize(status);
export const fvsSheetSituationLabel = (situation: string | null) => (situation ? (SHEET_SITUATION[situation] ?? humanize(situation)) : '');
export const fvsReleaseSituationLabel = (situation: string) => RELEASE_SITUATION[situation] ?? humanize(situation);
export const fvsSeverityLabel = (severity: string | null) => (severity ? (NC_SEVERITY[severity] ?? humanize(severity)) : 'sem severidade');
export const fvsOriginLabel = (origin: string | null) => (origin ? (NC_ORIGIN[origin] ?? humanize(origin)) : '');
export const fvsPhaseLabel = (phase: string | null) => (phase ? (WORK_PHASE[phase] ?? humanize(phase)) : '');
/** A situação da NC pelo status e pelo tipo de encerramento: em correção continua pendente; corrigida e verificada =
 * resolvida; fechada = concessão. */
export function fvsNcStatusLabel(nc: Pick<FvsNc, 'status' | 'tipo_encerramento'>): string {
  if (nc.status === 'aberta') return 'aberta';
  if (nc.status === 'em_correcao') return 'em correção';
  if (nc.status === 'cancelada') return 'cancelada';
  if (nc.tipo_encerramento === 'concessao' || nc.status === 'fechada') return 'encerrada por concessão (risco assumido)';
  if (nc.tipo_encerramento === 'resolucao' || nc.status === 'corrigida' || nc.status === 'verificada') return 'resolvida';
  return humanize(nc.status);
}
/** As situações em que a NC ainda espera correção. "Em correção" participa (decisão do usuário em 11/12/2026): conta
 * como aberta no painel do curto prazo, nos dashboards e na Claudia. Atenção: o `ncs_abertas` da consulta
 * `empreiteiros` e o painel da FVS contam só `aberta`. */
export const FVS_NC_PENDING_STATUSES = ['aberta', 'em_correcao'] as const;
export const fvsNcOpen = (nc: Pick<FvsNc, 'status'>) => (FVS_NC_PENDING_STATUSES as readonly string[]).includes(nc.status);
export const fvsNcClosed = (nc: Pick<FvsNc, 'status'>) => !fvsNcOpen(nc) && nc.status !== 'cancelada';
/** A NC aparece nas telas da FVS: as que a FVS esconde (`nas_leituras_da_fvs = false`) também ficam fora do Obra 360. */
export const fvsNcVisible = (nc: Pick<FvsNc, 'nas_leituras_da_fvs'>) => nc.nas_leituras_da_fvs !== false;
/** "ficha" ou "apontamento" pelo `tipo_fvs` (`a`/`b`); nulo quando não veio. */
export function fvsNcKind(nc: Pick<FvsNc, 'tipo_fvs'>): 'ficha' | 'apontamento' | null {
  const code = (nc.tipo_fvs ?? '').trim().toLowerCase();
  return code === 'a' ? 'ficha' : code === 'b' ? 'apontamento' : null;
}
/** Quem corrige a NC. Com os campos de 10/12/2026 vale o `empreiteiro_id` da consulta, mesmo vazio (vazio = ATR, nome
 * digitado ou ninguém: grupo "Sem empreiteiro"). Na leitura antiga, sem o campo, a regra da etapa 1: o da resolução
 * ou o da ficha, com o nome pelas fichas (`namesById`). */
export function fvsNcContractor(
  nc: FvsNc,
  sheet: Pick<FvsSheet, 'empreiteiro_id' | 'empreiteiro_nome'> | undefined,
  namesById?: ReadonlyMap<string, string>,
): { id: string | null; name: string; cnpj: string | null } {
  const clean = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
  const none = { id: null, name: '', cnpj: null };
  if ('empreiteiro_id' in nc) {
    if (!nc.empreiteiro_id) return none;
    const name =
      clean(nc.empreiteiro_nome) ||
      clean(namesById?.get(nc.empreiteiro_id)) ||
      (sheet?.empreiteiro_id === nc.empreiteiro_id ? clean(sheet.empreiteiro_nome) : '');
    return name ? { id: nc.empreiteiro_id, name, cnpj: nc.empreiteiro_cnpj ?? null } : none;
  }
  const id = nc.empreiteiro_resolucao_id || sheet?.empreiteiro_id || null;
  const name = clean(id ? namesById?.get(id) : '') || clean(sheet?.empreiteiro_nome);
  return name ? { id, name, cnpj: null } : none;
}
/** Quem responde pela NC sem empreiteiro: "ATR" (responsável interno, com o nome quando veio) ou o nome digitado. */
export function fvsNcOtherResponsible(nc: Pick<FvsNc, 'responsavel_tipo' | 'responsavel_nome'>): string | null {
  const name = (nc.responsavel_nome ?? '').replace(/\s+/g, ' ').trim();
  if (nc.responsavel_tipo === 'interno') return name ? `ATR · ${name}` : 'ATR';
  return name || null;
}
