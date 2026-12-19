import { COST_ALERT_HINT, COST_ALERT_LABEL, COST_TREND_RULE_LABEL } from '../../domain/cost-control';
import {
  COST_RULES,
  type CostBucket,
  type CostControlReport,
  type CostPackageAlert,
  type CostPackageRow,
  type CostSnapshotSummary,
} from '../../domain/cost-control-types';
import { idpTone } from '../../domain/lob-performance';
import {
  brasiliaDay,
  COST_SOURCE_NOTE,
  costControlBlockFromReport,
  costControlLine,
  costControlPortfolioOf,
  costControlPortfolioText,
  costCpiText,
  costMoneyFull,
  costMoneyShort,
  costPercent,
  costSignedMoney,
  costSignedMoneyFull,
  costVarianceShare,
} from '../../modules/dashboard/cost-control-block';
import type { CostControlBlock } from '../../modules/dashboard/extras/types';
import type { AgentToolSpec } from './agent-tools';
import type { ModuleReportEntry } from './agent-module-reports';

/** `consultar_custos` (19/12/2026): a Claudia geral lê o Controle de custos (aba 2.1, grupo "2 · Custo"), pela premissa
 * do usuário de 01/12/2026 (todo dado que existe vai aos dashboards, ao PDF e à Claudia). Os números são os da própria
 * tela 2.1: o carregador devolve a mesma montagem (`loadCostControl`: Linha de Balanço atual + última leitura do Sienge
 * + histórico das fotos), e aqui só se escreve o texto. Funções puras: a despachante (`agent-global-tools.ts`) resolve a
 * obra e o carregador (`global-data.ts`) só lê para quem tem o módulo `custos`; sem ele, `null` e a resposta é "não
 * está disponível". Uma obra = origem dos números, leitura, corte, totais, avisos, a regra da tendência, cada pacote
 * com a regra aplicada, indiretos, fora dos pacotes, sem pacote e a tendência das últimas fotos; "todas" = a linha de
 * cada obra e a soma. Sempre com "valores nominais, sem INCC". */

// ─── Limites ────────────────────────────────────────────────────────────────────

const MAX_CHARS = 11_500;
/** Fotos da tendência semana a semana na resposta. */
const HISTORY_SHOWN = 8;
/** Itens e documentos de um pacote pedido pelo nome. */
const DETAIL_SHOWN = 12;
/** Pacotes listados, do texto mais completo ao mais curto, até caber em `MAX_CHARS`. */
const PACKAGE_LIMITS = [Number.POSITIVE_INFINITY, 40, 25, 15, 8, 4, 2];

// ─── Spec ───────────────────────────────────────────────────────────────────────

export const COST_TOOL_SPEC: AgentToolSpec = {
  name: 'consultar_custos',
  description: `Controle de custos (aba 2.1, grupo "2 · Custo"), de uma obra ou de todas: orçado (orçamento atual do Sienge), realizado (títulos emitidos: nota, medição de contrato, recibo, fatura, guia) até a data de corte e até hoje, comprometido (previsões financeiras de contratos e pedidos), agregado, IDC dos diretos (agregado ÷ realizado até o corte, nas faixas do IDP), tendência e desvio (tendência − orçado; positivo = estouro), por pacote da Linha de Balanço e no total. Os números vêm das parcelas do contas a pagar do Sienge com a apropriação, ligadas aos pacotes pela mesma ligação da visão Custos (aba 1.1). Data de corte = a última medição fechada da Linha de Balanço (aviso quando passa de ${COST_RULES.staleMeasurementDays} dias). Traz a regra da tendência de cada pacote (medido ${costPercent(COST_RULES.measuredMin)} ou mais: realizado ÷ % medido; menos que isso, ou medido sem realizado: o maior entre orçado e realizado + comprometido; concluído: realizado + comprometido), os avisos (saldo maior que o que falta, contratado acima do orçado, gasto sem medição), os indiretos (item repartido entre ${COST_RULES.indirectMinPackages} ou mais pacotes, tendência pela média dos últimos ${COST_RULES.indirectAverageMonths} meses), "Fora dos pacotes", "Sem pacote" e a tendência das últimas fotos semanais. Com "pacote", só os pacotes que casam, com os itens do orçamento e os documentos do Sienge. Com "todas" as obras, uma linha por obra e a soma. Valores nominais, sem INCC. Só lê: a leitura do Sienge sai toda segunda às 7h ou pelo botão "Atualizar do Sienge" da aba 2.1.`,
  input_schema: {
    type: 'object',
    properties: {
      obra: {
        type: 'string',
        description: 'Nome, sigla ou id da obra, ou "todas" para todas as obras. Sem ela, vale a obra da tela em que a pessoa está.',
      },
      pacote: {
        type: 'string',
        description:
          'Parte do nome de um pacote da Linha de Balanço (ex.: "alvenaria"): mostra só os pacotes que casam, com os itens do orçamento e os documentos do Sienge. Só com uma obra.',
      },
    },
    additionalProperties: false,
  },
};

// ─── Entrada ────────────────────────────────────────────────────────────────────

/** O que o carregador devolve de uma obra: a mesma montagem da tela 2.1 (`CostControlView`), sem o horário do botão. */
export interface CostRead {
  report: CostControlReport;
  /** Resumos das fotos, da mais antiga para a mais nova. */
  history: CostSnapshotSummary[];
  readAt: string | null;
  siengeLinked: boolean;
}

const str = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const fold = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

// ─── Textos ─────────────────────────────────────────────────────────────────────

const dmy = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
const TIME = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
const readText = (readAt: string) => `${dmy(brasiliaDay(readAt))} às ${TIME.format(new Date(readAt))}`;
/** As faixas do IDP aplicadas ao IDC, com "crítico" no lugar de "atrasado" (a tela 2.1 usa as mesmas cores). */
const CPI_TONE_LABEL = { good: 'em dia', warn: 'atenção', bad: 'crítico' } as const;
const cpiText = (cpi: number | null) =>
  cpi === null ? '— (sem medição ou sem realizado nos pacotes)' : `${costCpiText(cpi)} (${CPI_TONE_LABEL[idpTone(cpi)]})`;
const varianceText = (variance: number, budget: number) => {
  const share = costVarianceShare(variance, budget);
  return `${costSignedMoneyFull(variance)}${share ? `, ${share} do orçado` : ''}`;
};

export const COST_RULES_TEXT = `Regra da tendência por pacote: medido ${costPercent(COST_RULES.measuredMin)} ou mais na data de corte = realizado até o corte ÷ % medido; medido abaixo de ${costPercent(
  COST_RULES.measuredMin,
)}, ou medido sem nada realizado até o corte = o maior entre o orçado e o realizado + comprometido; medido ${costPercent(
  COST_RULES.doneMin,
)} ou mais (concluído) = realizado + comprometido. IDC dos diretos = agregado (orçado × % medido) ÷ realizado até o corte, somando os pacotes; 1,00 ou mais em dia, 0,90 a 0,99 atenção, abaixo de 0,90 crítico. Desvio = tendência − orçado: positivo é estouro.`;

const alertsLine = (alerts: readonly CostPackageAlert[]) => alerts.map(alert => COST_ALERT_LABEL[alert]).join(', ');

function packageLine(p: CostPackageRow, cut: boolean): string {
  const parts = [
    `orçado ${costMoneyShort(p.budget)}`,
    cut
      ? `realizado ${costMoneyShort(p.actualAtCut)} até o corte (${costMoneyShort(p.actual)} até hoje)`
      : `realizado ${costMoneyShort(p.actual)}`,
    `comprometido ${costMoneyShort(p.committed)}`,
    `medido ${costPercent(p.measured)}`,
    `tendência ${costMoneyShort(p.forecast)} (desvio ${costSignedMoney(p.variance)})`,
    `IDC ${costCpiText(p.cpi)}`,
    `regra: ${COST_TREND_RULE_LABEL[p.rule]}`,
    p.alerts.length ? `avisos: ${alertsLine(p.alerts)}` : '',
  ].filter(Boolean);
  return `- ${p.name}: ${parts.join(' · ')}`;
}

function bucketLine(label: string, bucket: CostBucket, cut: boolean): string {
  const actual = cut
    ? `realizado ${costMoneyFull(bucket.actualAtCut)} até o corte (${costMoneyFull(bucket.actual)} até hoje)`
    : `realizado ${costMoneyFull(bucket.actual)}`;
  return `${label}: orçado ${costMoneyFull(bucket.budget)} · ${actual} · comprometido ${costMoneyFull(bucket.committed)} · tendência ${costMoneyFull(
    bucket.forecast,
  )} (desvio ${costSignedMoneyFull(bucket.variance)})`;
}

function packageDetail(p: CostPackageRow): string[] {
  const lines: string[] = [];
  const items = [...p.items]
    .sort((a, b) => b.actual + b.committed - (a.actual + a.committed) || b.budget - a.budget)
    .slice(0, DETAIL_SHOWN);
  if (items.length) {
    lines.push(`  Itens do orçamento do Sienge (${items.length} de ${p.items.length}, do maior realizado + comprometido):`);
    for (const item of items)
      lines.push(
        `  · ${item.code} ${item.description}: orçado ${costMoneyShort(item.budget)}, realizado ${costMoneyShort(item.actual)}, comprometido ${costMoneyShort(item.committed)}`,
      );
  }
  const documents = [...p.documents].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).slice(0, DETAIL_SHOWN);
  if (documents.length) {
    lines.push(`  Documentos do Sienge (${documents.length} de ${p.documents.length}, do maior valor):`);
    for (const doc of documents)
      lines.push(
        `  · ${doc.kind === 'realizado' ? 'Realizado' : 'Comprometido'} ${costMoneyShort(doc.amount)} · ${doc.documentName || doc.document} · ${
          doc.creditor
        } · ${dmy(doc.date)}`,
      );
  }
  return lines;
}

function cutLine(report: CostControlReport): string {
  if (!report.cutDate)
    return 'Sem data de corte: nenhuma medição fechada na Linha de Balanço. O realizado é o de hoje e a tendência de cada pacote fica no maior entre o orçado e o realizado + comprometido.';
  const number = report.measurementNumber !== null ? ` (nº ${report.measurementNumber})` : '';
  const age = report.measurementAgeDays !== null ? `, há ${report.measurementAgeDays} dias` : '';
  const open =
    report.openMeasurementNumber !== null
      ? ` Há uma medição aberta na aba 1.1 (nº ${report.openMeasurementNumber}${
          report.openMeasurementDate ? `, de ${dmy(report.openMeasurementDate)}` : ''
        }): fechá-la atualiza o corte.`
      : ' Feche a próxima medição na aba 1.1 para atualizar o corte.';
  const stale = report.measurementStale
    ? ` Aviso: a medição tem mais de ${COST_RULES.staleMeasurementDays} dias, então a tendência usa um medido antigo.${open}`
    : '';
  return `Data de corte: ${dmy(report.cutDate)}, a última medição fechada da Linha de Balanço${number}${age}. O realizado até o corte é o que entra no IDC e na tendência; o realizado até hoje aparece ao lado.${stale}`;
}

/** Uma obra: tudo, com a lista dos pacotes cortada só se o texto passar de `MAX_CHARS`. */
function oneWork(entry: ModuleReportEntry<CostRead>, input: Record<string, unknown>): string {
  const { report, history, siengeLinked } = entry.data;
  const head = 'Controle de custos (aba 2.1).';
  if (!report.hasReading || !report.readAt)
    return [
      head,
      siengeLinked
        ? 'A obra está ligada a um empreendimento do Sienge, mas ainda não tem leitura: a primeira sai na segunda às 7h ou pelo botão "Atualizar do Sienge" da aba 2.1 (no máximo uma vez por hora).'
        : 'A obra não está ligada a um empreendimento do Sienge (Configurações da obra), então não há leitura do controle de custos. Depois de ligar, a leitura sai na segunda às 7h ou pelo botão "Atualizar do Sienge" da aba 2.1.',
    ].join('\n');
  const cut = report.cutDate !== null;
  const t = report.totals;
  const lines: string[] = [head, `De onde vêm os números: ${COST_SOURCE_NOTE}`];
  lines.push(
    `Sienge lido em ${readText(report.readAt)}. A leitura semanal sai toda segunda às 7h; o botão "Atualizar do Sienge" lê de novo no máximo uma vez por hora.`,
  );
  lines.push(cutLine(report));
  const actual = cut
    ? `realizado até o corte ${costMoneyFull(t.actualAtCut)} (até hoje ${costMoneyFull(t.actual)})`
    : `realizado ${costMoneyFull(t.actual)}`;
  lines.push(
    `Totais da obra: orçado ${costMoneyFull(t.budget)} · ${actual} · comprometido ${costMoneyFull(t.committed)} · agregado ${costMoneyFull(
      t.earned,
    )} · IDC dos diretos ${cpiText(t.cpi)} · tendência ${costMoneyFull(t.forecast)} (desvio ${varianceText(t.variance, t.budget)}).`,
  );
  const counts = new Map<CostPackageAlert, number>();
  for (const p of report.packages) for (const alert of p.alerts) counts.set(alert, (counts.get(alert) ?? 0) + 1);
  lines.push(
    report.alertCount
      ? `Avisos: ${report.alertCount} ${report.alertCount === 1 ? 'pacote' : 'pacotes'} com aviso. ${[...counts]
          .map(([alert, count]) => `${COST_ALERT_LABEL[alert]} (${count}): ${COST_ALERT_HINT[alert]}`)
          .join(' ')}`
      : 'Avisos: nenhum pacote com aviso.',
  );
  lines.push(COST_RULES_TEXT);

  const asked = str(input.pacote);
  const wanted = fold(asked);
  const matched = wanted ? report.packages.filter(p => fold(p.name).includes(wanted)) : report.packages;
  const ordered = [...matched].sort((a, b) => b.variance - a.variance || a.name.localeCompare(b.name, 'pt-BR'));

  const tail: string[] = [''];
  const indirect = report.indirect;
  tail.push(
    bucketLine(
      `Indiretos (itens do orçamento repartidos entre ${COST_RULES.indirectMinPackages} ou mais pacotes, tendência pelo tempo)`,
      indirect,
      cut,
    ),
  );
  if (indirect.monthlyAverage || indirect.monthlyBudget)
    tail.push(
      `  Tendência dos indiretos = realizado até o corte + média mensal dos últimos ${COST_RULES.indirectAverageMonths} meses fechados (${costMoneyFull(
        indirect.monthlyAverage,
      )}) × ${indirect.monthsRemaining.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} meses até o término do cronograma, nunca abaixo do realizado + comprometido; orçado por mês ${costMoneyFull(
        indirect.monthlyBudget,
      )}.${indirect.lowBurn ? ' Aviso: a média mensal está abaixo da metade do orçado por mês (indireto talvez apropriado em outro lugar).' : ''}`,
    );
  tail.push(bucketLine('Fora dos pacotes (item da ligação sem pacote, ou de pacote apagado da Linha de Balanço)', report.outside, cut));
  tail.push(bucketLine('Sem pacote (apropriação em item do Sienge que a ligação não alcança)', report.unlinked, cut));
  if (report.unlinked.actual + report.unlinked.committed > 0)
    tail.push('  Para levar o "Sem pacote" a um pacote, ligue o item na visão Custos da aba 1.1 (a mesma ligação vale para a 2.1).');
  const shownHistory = history.slice(-HISTORY_SHOWN);
  if (shownHistory.length > 1)
    tail.push(
      '',
      `Tendência nas últimas fotos semanais: ${shownHistory
        .map(s => `${dmy(s.takenOn)} ${costMoneyShort(s.totals.forecast)} (desvio ${costSignedMoney(s.totals.variance)})`)
        .join('; ')}.`,
    );
  tail.push(
    '',
    'Valores nominais, sem INCC. O detalhe de cada pacote (itens do orçamento e documentos do Sienge) abre com o clique na linha da aba 2.1.',
  );

  const build = (limit: number) => {
    const shown = ordered.slice(0, limit);
    const body: string[] = [''];
    if (wanted && !matched.length)
      body.push(`Nenhum pacote com "${asked}" no nome. Pacotes da obra: ${report.packages.map(p => p.name).join(', ')}.`);
    else {
      body.push(
        wanted
          ? `Pacotes com "${asked}" no nome (${matched.length}):`
          : `Pacotes (${report.packages.length} com dinheiro na obra, do maior desvio para o menor${
              shown.length < ordered.length ? `; os ${shown.length} primeiros` : ''
            }):`,
      );
      for (const p of shown) {
        body.push(packageLine(p, cut));
        if (wanted) body.push(...packageDetail(p));
      }
      if (shown.length < ordered.length)
        body.push(`… e mais ${ordered.length - shown.length} pacotes, com desvio menor: peça um pacote pelo nome (campo "pacote").`);
    }
    return [...lines, ...body, ...tail].join('\n');
  };
  let text = '';
  for (const limit of PACKAGE_LIMITS) {
    text = build(limit);
    if (text.length <= MAX_CHARS) return text;
  }
  return `${text.slice(0, MAX_CHARS - 60)}\n… (texto cortado: peça um pacote pelo nome.)`;
}

/** O bloco de uma obra montado agora, como a tela 2.1, com a foto anterior à leitura atual para a variação. */
function blockOf(read: CostRead, today: string): CostControlBlock | undefined {
  const last = read.history.at(-1);
  const previous = last && read.report.readAt && last.readAt === read.report.readAt ? read.history.at(-2) : last;
  return costControlBlockFromReport(read.report, {
    today,
    ...(previous
      ? { previous: { takenOn: previous.takenOn, readAt: previous.readAt, source: 'semanal' as const, summary: previous } }
      : {}),
  });
}

/** "Todas": a linha de cada obra (a mesma do Dashboard geral e do resumo semanal) e a soma das obras. */
function allWorks(entries: ModuleReportEntry<CostRead>[], today: string): string {
  const lines = [`Controle de custos (aba 2.1), ${entries.length} obras, montado agora como a tela 2.1:`];
  const rows: { work: { id: string; name: string; code: string }; costControl: CostControlBlock }[] = [];
  for (const entry of entries) {
    const block = blockOf(entry.data, today);
    if (block) rows.push({ work: { id: entry.workId, name: entry.workName, code: '' }, costControl: block });
    lines.push(
      `- ${entry.workName}: ${
        block
          ? costControlLine(block)
          : entry.data.siengeLinked
            ? 'ligada ao Sienge, ainda sem leitura (sai na segunda às 7h ou pelo botão "Atualizar do Sienge" da aba 2.1)'
            : 'sem ligação com um empreendimento do Sienge, sem controle de custos'
      }`,
    );
  }
  const total = costControlPortfolioOf(rows);
  if (total.works > 1) lines.push('', `Somando as obras: ${costControlPortfolioText(total)}. O IDC não se soma entre obras.`);
  lines.push(
    '',
    `De onde vêm os números: ${COST_SOURCE_NOTE}`,
    'Os pacotes, a regra da tendência de cada um e os avisos saem com uma obra por vez.',
  );
  const text = lines.join('\n');
  return text.length <= MAX_CHARS ? text : `${text.slice(0, MAX_CHARS - 60)}\n… (texto cortado: peça menos obras.)`;
}

/** O relatório de `runModuleTool`: uma obra = tudo; mais de uma = a linha de cada obra e a soma. */
export function costReport(entries: ModuleReportEntry<CostRead>[], input: Record<string, unknown>, today: string): string {
  if (!entries.length) return 'Nenhuma obra com o controle de custos.';
  return entries.length === 1 ? oneWork(entries[0], input) : allWorks(entries, today);
}
