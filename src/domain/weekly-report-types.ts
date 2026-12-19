import type { LocalDate } from './entities';
import type { SupplyPortfolioResponse } from './supply';
import type { StockEntrySummary } from './stock-entry';
import type { WeeklyCell, WeeklySummary } from './weekly-summary';
import type { WorkdayCoverage } from '../modules/dashboard/extras/types';
import type { PortfolioData } from '../modules/dashboard/portfolio/types';

/** Relatório semanal por e-mail (01/12/2026, modelo aprovado "Relatório semanal do Obra 360",
 * https://claude.ai/artifact/C2FTFB9EALWYDbHDHw2GyJ, 13 regras). Substitui o corpo do resumo de 12/11/2026:
 * mesmo horário, mesmos destinatários e mesma chave de idempotência, agora com todos os indicadores dos doze
 * módulos. Este arquivo é só o contrato entre as três partes:
 *
 * 1. `infrastructure/email/weekly-report-sources.ts` lê o banco e devolve `WeeklyReportSources`;
 * 2. `domain/weekly-report.ts` (`buildWeeklyReport`, puro) transforma as fontes no relatório pronto para
 *    desenhar (`WeeklyReport`): textos, cores e ordem já decididos;
 * 3. `domain/weekly-report-render.ts` (`renderWeeklyReport`, puro) desenha o HTML e o texto do e-mail.
 *
 * O Obra 360 monta o e-mail inteiro (regra 13) e o grava na fila de e-mail própria (`outbound_emails`); quem entrega
 * é o fluxo do n8n da ATR, pela caixa aplicativo@ (até a V1.37.2, de 16/12/2026, o Takt Hub, com o modelo `obra360.html`; detalhes
 * em `docs/email.md`). Só tipos. */

// ─── Fontes (o que a leitura do banco entrega) ──────────────────────────────────────────────────────

/** Diário de Obra (3.4) de uma obra na semana: os dias úteis com diário enviado ao Sienge (`daily_reports.sent_at`
 * preenchido, pela `report_date`). `absent` = a obra nunca teve diário (sai "Não usa"); `unavailable` = a leitura
 * falhou (sai "Indisponível"). Os dias esperados seguem `workdayCoverage` (segunda a sexta, sem feriado nacional,
 * até a véspera de hoje). */
export type DiaryWeek = { kind: 'absent' } | { kind: 'unavailable' } | { kind: 'ready'; coverage: WorkdayCoverage };

/** Estoque (3.5) de uma obra na semana: saídas lançadas no Sienge na semana e, quando a posição do Sienge foi
 * lida, os itens com mínimo cadastrado abaixo dele (`belowMinimum` ausente = posição não lida; o e-mail cala).
 * `absent` = a obra não usa o estoque (nenhum item, saída nem mínimo cadastrado). */
export type StockWeek =
  { kind: 'absent' } | { kind: 'unavailable' } | { kind: 'ready'; exits: number; belowMinimum?: number; belowMinimumItems?: string[] };

/** Entradas de nota do Estoque (3.5) de uma obra na semana (07/12/2026, regra 15 do modelo da entrada de nota), pelo
 * dia de Brasília em que cada entrada foi registrada, de segunda a sábado (`summarizeStockEntries`):
 * - `launched`: notas lançadas no Sienge; `launchedValue`: a soma dos totais delas;
 * - `divergent`: notas divergentes (o confronto com o pedido não bateu e o Suprimentos foi avisado; a mesma nota
 *   avisada de novo conta uma vez);
 * - `failed`: falhas no lançamento (o Sienge criou a nota e recusou os itens, ou não confirmou); `refused`: recusadas
 *   pelo Sienge sem nada criado lá;
 * - `excluded` (11/12/2026): excluídas (a nota de compra foi excluída no Sienge e a exclusão conferida no Obra 360;
 *   não contam como lançadas nem somam valor);
 * - `unstocked` (11/12/2026): lançadas em que o Sienge deixou ao menos um insumo fora do estoque (regra do cadastro
 *   do insumo no Sienge);
 * - `averageDays` e `maxDays`: dias da emissão da nota ao registro da entrada, só das lançadas com data de emissão
 *   (nulos sem nenhuma);
 * - `bySupplier`: os fornecedores com divergência na semana, do que mais diverge para o que menos.
 * Só a obra com alguma entrada na semana tem a chave. */
export type StockEntryWeek = Pick<
  StockEntrySummary,
  'launched' | 'divergent' | 'failed' | 'refused' | 'excluded' | 'unstocked' | 'launchedValue' | 'averageDays' | 'maxDays' | 'bySupplier'
>;

/** Uso do sistema na semana (segunda a sábado, `access_usage`), por obra, e a Claudia. */
export interface UsageWeek {
  byWork: {
    workId: string;
    /** Pessoas distintas que abriram alguma tela da obra. */
    people: number;
    /** Segundos somados nas telas da obra. */
    seconds: number;
    /** Até 2 telas com mais tempo, já com o nome que a pessoa vê ("Curto prazo", "Linha de Balanço"). */
    topScreens: string[];
  }[];
  /** Ausente = leitura falhou; a seção sai sem a linha da Claudia. */
  /** `conversations` = perguntas respondidas na semana (`agent_usage.kind = 'pergunta'`). */
  agent?: { conversations: number; costUsd: number; monthlyBudgetUsd: number };
}

/** Uma semana inteira de fontes: o resumo de 12/11 (planejamento, histograma e produtividade com as regras de
 * "cumprir"), o Dashboard geral composto no servidor para a semana (escala semanal) e o que o Dashboard geral não
 * tem (diário, estoque). As chaves de `diary`, `stock` e `entries` são os ids das obras. `entries` (07/12/2026): as
 * entradas de nota, só das obras com entrada na semana; ausente quando não foram lidas (sem a migração 0069 ou
 * falha da leitura): a seção some do e-mail. */
export interface WeeklyReportWeek {
  summary: WeeklySummary;
  portfolio: PortfolioData;
  diary: Record<string, DiaryWeek>;
  stock: Record<string, StockWeek>;
  entries?: Record<string, StockEntryWeek>;
}

export interface WeeklyReportSources {
  /** Segunda-feira da semana do relatório. */
  week: LocalDate;
  /** Dia de Brasília em que o relatório foi montado. */
  today: LocalDate;
  current: WeeklyReportWeek;
  /** A semana anterior, para as setas dos cartões (regra 6); ausente se a leitura falhou (cartões sem seta). */
  previous?: WeeklyReportWeek;
  usage?: UsageWeek;
  /** Cronograma de suprimentos de todas as obras ativas (15/12/2026, regra 15 do modelo "Cronograma de suprimentos";
   * substitui as compras previstas da central de compras de 09/12): a resposta de `readSupplyPortfolio`, um retrato de
   * hoje (a contratação nasce da Linha de Balanço na hora, não há semana). Ausente quando a leitura falhou;
   * `available: false` sem a migração 0078. Nos dois casos a parte de suprimentos some do e-mail. */
  supply?: SupplyPortfolioResponse;
}

// ─── Relatório pronto para desenhar ─────────────────────────────────────────────────────────────────

/** Cor de um número ou detalhe, sempre com o texto junto (regra 7). */
export type ReportTone = 'ok' | 'warn' | 'bad' | 'neutral';

/** Uma célula das tabelas de indicadores: o número principal e uma linha de detalhe. `main` = "—" sem dado. */
export interface ReportCell {
  main: string;
  detail?: string;
  tone?: ReportTone;
  detailTone?: ReportTone;
}

/** Um cartão do topo (regra 4: oito cartões). `delta` é a seta contra a semana anterior (regra 6): `good` diz se a
 * mudança é boa (verde) ou ruim (vermelho), já considerando os números que melhoram ao cair. */
export interface ReportCard {
  label: string;
  value: string;
  detail: string;
  delta?: { text: string; good: boolean };
}

/** "Quem cumpriu a semana" (regra 5): uma linha por obra com os quatro itens; `all` = cumpriu tudo. */
export interface ReportRoutineRow {
  work: string;
  planning: WeeklyCell;
  headcount: WeeklyCell;
  production: WeeklyCell;
  diary: WeeklyCell;
  all: boolean;
}

/** Uma tabela por grupo do menu (regra 4): Prazo, Controles de obra, SST e Uso do sistema e, desde 07/12/2026, as
 * Entradas de nota do Estoque (3.5), logo depois dos Controles de obra (só as obras com entrada na semana); desde
 * 15/12/2026, Suprimentos (cronograma de suprimentos, regra 15; no lugar das Compras previstas de 09/12), depois das
 * entradas: uma linha por contratação, as próximas a começar, com a obra e o insumo na coluna da obra (retrato de
 * hoje). Até 4 colunas de indicadores além da obra. Obra sem nenhum dado na seção fica fora de `rows` e entra em
 * `footnotes` ("Sem dado de prazo: Bioma, Sonatta."), assim como a legalização, que só algumas obras têm. */
export interface ReportSection {
  /** `custo` (19/12/2026): a seção "2 · Custo", com o controle de custos (2.1) de cada obra. */
  key: 'prazo' | 'custo' | 'controles' | 'entradas' | 'suprimentos' | 'sst' | 'uso';
  title: string;
  /** Texto pequeno à direita do título ("fluxo na semana, retrato no sábado"). */
  note?: string;
  columns: string[];
  rows: { work: string; cells: ReportCell[] }[];
  footnotes: string[];
}

export interface WeeklyReport {
  /** Segunda, sexta e sábado da semana. */
  week: LocalDate;
  friday: LocalDate;
  saturday: LocalDate;
  /** "Relatório da semana 23/11 a 27/11: 2 de 10 obras cumpriram tudo · PPC 81%" (até 200 caracteres). */
  subject: string;
  /** A frase de abertura, com os números já arredondados dos cartões. */
  sentence: string;
  cards: ReportCard[];
  routine: { rows: ReportRoutineRow[]; score: { ok: number; of: number } };
  /** Na ordem: prazo, controles, entradas, sst, uso. Seção sem nenhuma linha e sem nota fica fora. */
  sections: ReportSection[];
  /** Até 8 pontos de atenção, sem IA (regra 9). */
  attention: string[];
}

/** O que o desenho recebe além do relatório. Os links já vêm validados (só https). */
export interface WeeklyReportRenderOptions {
  firstName?: string;
  dashboardLink?: string;
  pdfLink?: string;
  /** Pedido pelo botão do Dashboard geral, fora do sábado. */
  manual?: boolean;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

/** Teto do e-mail montado, em bytes UTF-8 do JSON `{ html, text }` (regra 13: a fila do Takt Hub aceitava 64 KB para
 * o modelo `obra360.html`, e a folga cobria a diferença entre o JSON e o jsonb; o teto ficou na fila própria, que
 * aceita até 65000 caracteres de HTML e 20000 de texto). O Gmail corta mensagens acima de ~102 KB. */
export const WEEKLY_REPORT_BUDGET = 60_000;
