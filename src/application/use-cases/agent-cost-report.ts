import { overBudgetItemNodes } from '../../domain/cost-budget-tree';
import { COST_ALERT_HINT, COST_ALERT_LABEL, COST_TREND_RULE_LABEL } from '../../domain/cost-control';
import {
  COST_RULES,
  type CostBucket,
  type CostBudgetItemLink,
  type CostBudgetNode,
  type CostBudgetTree,
  type CostControlReport,
  type CostPackageAlert,
  type CostPackageRow,
  type CostSnapshotSummary,
} from '../../domain/cost-control-types';
import { idpTone } from '../../domain/lob-performance';
import {
  brasiliaDay,
  COST_SOURCE_NOTE,
  costCommittedBalanceFull,
  costCommittedBalanceShort,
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
import { gapText, linkLabel, percentOrDash } from '../../modules/custos/budget-format';
import type { AgentToolSpec } from './agent-tools';
import type { ModuleReportEntry } from './agent-module-reports';

/** `consultar_custos` (19/12/2026): a Claudia geral lê o Controle de custos (aba 2.1, grupo "2 · Custo"), pela premissa
 * do usuário de 01/12/2026 (todo dado que existe vai aos dashboards, ao PDF e à Claudia). Os números são os da própria
 * tela 2.1: o carregador devolve a mesma montagem (`loadCostControl`: Linha de Balanço atual + última leitura do Sienge
 * + histórico das fotos), e aqui só se escreve o texto. Funções puras: a despachante (`agent-global-tools.ts`) resolve a
 * obra e o carregador (`global-data.ts`) só lê para quem tem o módulo `custos`; sem ele, `null` e a resposta é "não
 * está disponível". Uma obra = origem dos números, leitura, corte, totais, avisos, a regra da tendência, cada pacote
 * com a regra aplicada, indiretos, fora dos pacotes, sem pacote e a tendência das últimas fotos; "todas" = a linha de
 * cada obra e a soma. Sempre com "valores nominais, sem INCC".
 *
 * V1.40.1 (19/12/2026), visão "Por linha do orçamento" (`report.budgetTree`, montada em `domain/cost-budget-tree.ts`):
 * a resposta da obra ganha os totais por unidade construtiva e os itens acima do orçado (os 15 piores pelo saldo); o
 * campo `linha` procura linhas da EAP pelo código ("UC5 02.001", "02.001.002": a linha e as de baixo dela) ou por parte
 * da descrição (sem acento e sem caixa), até 30, das mais altas na árvore para as mais baixas, com os 5 maiores
 * documentos do Sienge em cada item; "todas" ganha a contagem de itens acima do orçado na linha de cada obra (vem de
 * `costControlLine`). Nenhuma regra de reais por papel aqui: a ferramenta inteira só responde a quem tem a aba 2.1.
 *
 * 20/12/2026, saldo do comprometido (regra do usuário): comprometido − realizado até hoje, só quando passa de zero;
 * zero ou menos sai "—". Vai logo depois do comprometido em toda linha (totais, pacote, item do pacote, indiretos, fora
 * dos pacotes, sem pacote, linhas da EAP e a linha de cada obra em "todas"), cada uma com os próprios números: o total
 * não é a soma das linhas. Não confundir com o "saldo" da visão por linha do orçamento (orçado − realizado − comprometido). */

// ─── Limites ────────────────────────────────────────────────────────────────────

const MAX_CHARS = 11_500;
/** Fotos da tendência semana a semana na resposta. */
const HISTORY_SHOWN = 8;
/** Itens e documentos de um pacote pedido pelo nome. */
const DETAIL_SHOWN = 12;
/** Pacotes e itens acima do orçado listados, do texto mais completo ao mais curto, até caber em `MAX_CHARS`. */
const PACKAGE_LIMITS: [packages: number, overBudget: number][] = [
  [Number.POSITIVE_INFINITY, 15],
  [40, 15],
  [25, 15],
  [15, 15],
  [15, 8],
  [8, 8],
  [8, 4],
  [4, 4],
  [2, 4],
  [2, 0],
];
/** Unidades construtivas com o total na resposta da obra. */
const UNITS_SHOWN = 12;
/** Linhas do orçamento achadas pelo campo "linha" e documentos do Sienge em cada item, do mais completo ao mais curto:
 * os documentos saem antes das linhas (pedido amplo quer ver mais linhas; o item pedido pelo código cabe com eles). */
const LINE_LIMITS: [lines: number, documents: number][] = [
  [30, 5],
  [30, 3],
  [30, 1],
  [30, 0],
  [25, 0],
  [20, 0],
  [15, 0],
  [10, 0],
  [5, 0],
];

// ─── Spec ───────────────────────────────────────────────────────────────────────

export const COST_TOOL_SPEC: AgentToolSpec = {
  name: 'consultar_custos',
  description: `Controle de custos (aba 2.1, grupo "2 · Custo"), de uma obra ou de todas: orçado (orçamento atual do Sienge), realizado (títulos emitidos: nota, medição de contrato, recibo, fatura, guia) até a data de corte e até hoje, comprometido (previsões financeiras de contratos e pedidos), saldo do comprometido (comprometido − realizado até hoje, só quando passa de zero; zero ou menos sai "—"; cada linha e o total com os próprios números), agregado, IDC dos diretos (agregado ÷ realizado até o corte, nas faixas do IDP), tendência e desvio (tendência − orçado; positivo = estouro), por pacote da Linha de Balanço e no total. Os números vêm das parcelas do contas a pagar do Sienge com a apropriação, ligadas aos pacotes pela mesma ligação da visão Custos (aba 1.1). Data de corte = a última medição fechada da Linha de Balanço (aviso quando passa de ${COST_RULES.staleMeasurementDays} dias). Traz a regra da tendência de cada pacote (medido ${costPercent(COST_RULES.measuredMin)} ou mais: realizado ÷ % medido; menos que isso, ou medido sem realizado: o maior entre orçado e realizado + comprometido; concluído: realizado + comprometido), os avisos (saldo maior que o que falta, contratado acima do orçado, gasto sem medição), os indiretos (item repartido entre ${COST_RULES.indirectMinPackages} ou mais pacotes, tendência pela média dos últimos ${COST_RULES.indirectAverageMonths} meses), "Fora dos pacotes", "Sem pacote" e a tendência das últimas fotos semanais. Com "pacote", só os pacotes que casam, com os itens do orçamento e os documentos do Sienge. Desde a V1.40.1, também a visão "Por linha do orçamento" (a EAP do orçamento do Sienge: unidade construtiva › grupos › item), com orçado, realizado até hoje, comprometido, saldo do comprometido, saldo (orçado − realizado − comprometido), % físico executado (no item, o medido dos pacotes que o recebem pela ligação; item indireto = avanço físico da obra; fora dos pacotes e sem pacote = sem % físico), % financeiro realizado (realizado até o corte ÷ orçado), a diferença entre os dois em pontos percentuais (positivo = gastou à frente do que executou), tendência e desvio de cada linha e a etiqueta "acima do orçado" (realizado + comprometido passa do orçado com ${costPercent(COST_RULES.committedTolerance)} de folga): a resposta da obra traz os totais por unidade construtiva e os itens acima do orçado (os 15 piores pelo saldo); com "linha", as linhas que casam com o código ou a descrição, com o pacote e os 5 maiores documentos do Sienge em cada item. Com "todas" as obras, uma linha por obra (com a contagem de itens acima do orçado) e a soma. Valores nominais, sem INCC. Só lê: a leitura do Sienge sai toda segunda às 7h ou pelo botão "Atualizar do Sienge" da aba 2.1.`,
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
      linha: {
        type: 'string',
        description:
          'Código ou parte da descrição de uma linha do orçamento do Sienge (ex.: "UC5 02.001", "02.001.002", "concreto"; sem acento e sem caixa): mostra as linhas da EAP que casam (o código traz a linha e as de baixo dela), até 30, das mais altas na árvore para as mais baixas, com orçado, realizado, comprometido, saldo do comprometido, saldo, % físico, % financeiro, diferença, tendência, desvio e "acima do orçado"; no item, o pacote e os 5 maiores documentos do Sienge. Só com uma obra.',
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
)} ou mais (concluído) = realizado + comprometido. IDC dos diretos = agregado (orçado × % medido) ÷ realizado até o corte, somando os pacotes; 1,00 ou mais em dia, 0,90 a 0,99 atenção, abaixo de 0,90 crítico. Desvio = tendência − orçado: positivo é estouro. Saldo do comprometido = comprometido − realizado até hoje, só quando passa de zero (zero ou menos sai "—"), em cada linha com os próprios números: o total não é a soma das linhas.`;

const alertsLine = (alerts: readonly CostPackageAlert[]) => alerts.map(alert => COST_ALERT_LABEL[alert]).join(', ');

function packageLine(p: CostPackageRow, cut: boolean): string {
  const parts = [
    `orçado ${costMoneyShort(p.budget)}`,
    cut
      ? `realizado ${costMoneyShort(p.actualAtCut)} até o corte (${costMoneyShort(p.actual)} até hoje)`
      : `realizado ${costMoneyShort(p.actual)}`,
    `comprometido ${costMoneyShort(p.committed)}`,
    `saldo do comprometido ${costCommittedBalanceShort(p)}`,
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
  return `${label}: orçado ${costMoneyFull(bucket.budget)} · ${actual} · comprometido ${costMoneyFull(
    bucket.committed,
  )} · saldo do comprometido ${costCommittedBalanceFull(bucket)} · tendência ${costMoneyFull(bucket.forecast)} (desvio ${costSignedMoneyFull(
    bucket.variance,
  )})`;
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
        `  · ${item.code} ${item.description}: orçado ${costMoneyShort(item.budget)}, realizado ${costMoneyShort(item.actual)}, comprometido ${costMoneyShort(
          item.committed,
        )}, saldo do comprometido ${costCommittedBalanceShort(item)}`,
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

// ─── Visão "Por linha do orçamento" (V1.40.1) ───────────────────────────────────

const KIND_LABEL: Record<CostBudgetNode['kind'], string> = {
  unidade: 'unidade construtiva',
  grupo: 'grupo',
  item: 'item',
  'sem-linha': 'lançamentos fora das unidades do orçamento',
};

/** Código com a unidade construtiva e nome ("UC5 02.001.002.001 Concreto"); o grupo sem nome fica só com o código. */
const budgetLabel = (node: Pick<CostBudgetNode, 'code' | 'description'>) => [node.code, node.description].filter(Boolean).join(' ');

/** Coluna Pacote do item, com todos os pacotes pelo nome (a tela abrevia a partir do terceiro). */
const linkText = (link: CostBudgetItemLink | undefined) =>
  link?.kind === 'pacote' ? link.packages.map(p => p.name).join(', ') : linkLabel(link);

/** Os números de uma linha da árvore, na ordem das colunas da tela. */
function budgetNumbers(node: CostBudgetNode, cut: boolean): string {
  const atCut = cut && Math.round(node.actualAtCut) !== Math.round(node.actual) ? ` (até o corte ${costMoneyShort(node.actualAtCut)})` : '';
  return [
    `orçado ${costMoneyShort(node.budget)}`,
    `realizado ${costMoneyShort(node.actual)}${atCut}`,
    `comprometido ${costMoneyShort(node.committed)}`,
    `saldo do comprometido ${costCommittedBalanceShort(node)}`,
    `saldo ${costMoneyShort(node.balance)}`,
    `% físico ${percentOrDash(node.physical)}`,
    `% financeiro ${percentOrDash(node.financial)}`,
    `diferença ${gapText(node.gap)}`,
    `tendência ${costMoneyShort(node.forecast)} (desvio ${costSignedMoney(node.variance)})`,
  ].join(' · ');
}

/** Uma linha da árvore para o campo "linha": tudo, com o pacote e a regra no item e os maiores documentos. */
function budgetNodeLines(node: CostBudgetNode, cut: boolean, documents: number, indent: string): string[] {
  const tail = [
    node.overBudget ? 'ACIMA DO ORÇADO' : '',
    node.kind === 'item' && node.link ? `pacote: ${linkText(node.link)}` : '',
    node.kind === 'item' && node.rule ? `regra: ${COST_TREND_RULE_LABEL[node.rule]}` : '',
  ].filter(Boolean);
  const lines = [
    `${indent}- ${budgetLabel(node) || 'Sem linha no orçamento'} (${KIND_LABEL[node.kind]}): ${budgetNumbers(node, cut)}${
      tail.length ? ` · ${tail.join(' · ')}` : ''
    }`,
  ];
  const docs = node.kind === 'item' ? (node.documents ?? []) : [];
  if (documents > 0 && docs.length) {
    const shown = [...docs].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).slice(0, documents);
    lines.push(`${indent}  Documentos do Sienge (${shown.length} de ${docs.length}, do maior valor):`);
    for (const doc of shown)
      lines.push(
        `${indent}  · ${doc.kind === 'realizado' ? 'Realizado' : 'Comprometido'} ${costMoneyShort(doc.amount)} · ${doc.document}${
          doc.documentName ? ` (${doc.documentName})` : ''
        } · ${doc.creditor} · ${dmy(doc.date)}`,
      );
  }
  return lines;
}

/** Como as colunas da visão viram conta (as mesmas regras do cabeçalho de `cost-budget-tree.ts`). */
function budgetRulesText(tree: CostBudgetTree, cut: boolean): string {
  const indirect =
    tree.workPhysical !== null
      ? `item indireto = o avanço físico da obra (${costPercent(tree.workPhysical)}, agregado ÷ orçado dos pacotes diretos)`
      : 'item indireto = o avanço físico da obra';
  return [
    `Regras da visão "Por linha do orçamento": realizado = títulos emitidos até hoje; saldo do comprometido = comprometido − realizado, só quando passa de zero (senão "—"); saldo = orçado − realizado − comprometido; "acima do orçado" = realizado + comprometido passa do orçado com ${costPercent(
      COST_RULES.committedTolerance,
    )} de folga (item sem orçado: qualquer lançamento).`,
    `% físico do item = o % medido dos pacotes que o recebem pela ligação, na data de corte, pesado pela fração de cada um; ${indirect}; fora dos pacotes e sem pacote = sem % físico; no grupo e na unidade, a média dos itens com % físico, pesada pelo orçado.`,
    `% financeiro = realizado até o corte ÷ orçado. Diferença = % financeiro − % físico, em pontos percentuais: positivo = gastou à frente do que executou (mais de ${costPercent(
      COST_RULES.gapTolerance,
    ).replace(
      '%',
      '',
    )} pontos pinta a célula de vermelho na tela; abaixo de −${costPercent(COST_RULES.gapTolerance).replace('%', '')}, de verde).`,
    `Tendência da linha = a regra dos pacotes com o % físico da linha (no grupo e na unidade, a soma das linhas); desvio = tendência − orçado. A soma das tendências das linhas pode diferir da tendência do cartão: lá os indiretos vão pelo tempo e cada pacote é uma conta só.`,
    cut
      ? ''
      : 'Sem medição fechada, nenhuma linha tem % físico: % físico e diferença ficam em "—", e o % financeiro usa o realizado até hoje.',
  ]
    .filter(Boolean)
    .join(' ');
}

/** Aviso da leitura sem os nomes dos grupos (feita antes da V1.40.1). */
const UNNAMED_NOTE =
  'Os nomes dos grupos da EAP chegam com a próxima leitura do Sienge (a desta obra é de antes da V1.40.1): por enquanto os grupos aparecem só com o código; unidades e itens já têm nome.';

/** O bloco da visão na resposta da obra: totais por unidade construtiva e os itens acima do orçado, até `overShown`. */
function budgetOverview(tree: CostBudgetTree, cut: boolean, overShown: number): string[] {
  if (!tree.nodes.length) return ['', 'Por linha do orçamento: a leitura do Sienge não trouxe linhas do orçamento.'];
  const lines = ['', `Por linha do orçamento (a EAP do orçamento do Sienge, ${tree.itemCount.toLocaleString('pt-BR')} itens):`];
  if (!tree.named) lines.push(UNNAMED_NOTE);
  const units = tree.nodes.slice(0, UNITS_SHOWN);
  lines.push('Totais por unidade construtiva:');
  for (const unit of units) lines.push(`- ${budgetLabel(unit) || 'Sem linha no orçamento'}: ${budgetNumbers(unit, cut)}`);
  if (tree.nodes.length > units.length) lines.push(`… e mais ${tree.nodes.length - units.length} unidades construtivas.`);
  if (tree.nodes.length > 1) lines.push(`- Total da árvore: ${budgetNumbers(tree.total, cut)}`);
  const over = overBudgetItemNodes(tree.nodes);
  if (!over.length) lines.push(`Linhas do orçamento acima do orçado: nenhuma (de ${tree.itemCount.toLocaleString('pt-BR')} itens).`);
  else {
    const shown = over.slice(0, overShown);
    lines.push(
      `Linhas do orçamento acima do orçado: ${tree.overBudgetItems.toLocaleString('pt-BR')} de ${tree.itemCount.toLocaleString('pt-BR')} itens${
        !shown.length
          ? '.'
          : shown.length === over.length
            ? ', do saldo mais negativo ao menos:'
            : `; os ${shown.length} piores pelo saldo:`
      }`,
    );
    for (const node of shown)
      lines.push(
        `- ${budgetLabel(node)}: orçado ${costMoneyShort(node.budget)} · realizado ${costMoneyShort(node.actual)} · comprometido ${costMoneyShort(
          node.committed,
        )} · saldo do comprometido ${costCommittedBalanceShort(node)} · saldo ${costMoneyShort(node.balance)} · pacote: ${linkText(node.link) || '—'}`,
      );
    if (shown.length < over.length)
      lines.push(`… e mais ${over.length - shown.length}: peça uma linha pelo código ou pelo nome (campo "linha").`);
  }
  lines.push(budgetRulesText(tree, cut));
  return lines;
}

/** O código pedido no campo "linha" ("UC5 02.001", "uc 5", "02.001.002"), ou nulo quando é texto. */
function codeQuery(asked: string): { sheet: number | null; wbs: string } | null {
  const q = fold(asked)
    .replace(/[^a-z0-9.]+/g, ' ')
    .trim();
  const match = /^(?:uc ?(\d+))? ?(\d+(?:\.\d+)*)?\.?$/.exec(q);
  if (!match || (!match[1] && !match[2])) return null;
  return { sheet: match[1] ? Number(match[1]) : null, wbs: match[2] ?? '' };
}

/** As linhas da árvore que casam com o campo "linha", na ordem da árvore. Código: a linha e as de baixo dela (na
 * unidade pedida, se houver); texto: a descrição ou o código contêm o pedido, sem acento e sem caixa. Código sem
 * linha nenhuma cai na busca por texto. */
function findBudgetLines(tree: CostBudgetTree, asked: string): CostBudgetNode[] {
  const all: CostBudgetNode[] = [];
  const walk = (node: CostBudgetNode) => {
    all.push(node);
    node.children?.forEach(walk);
  };
  tree.nodes.forEach(walk);
  const code = codeQuery(asked);
  if (code) {
    const hits = all.filter(node => {
      const parsed = /^UC(\d+)(?: (.+))?$/.exec(node.code);
      if (!parsed) return false;
      if (code.sheet !== null && Number(parsed[1]) !== code.sheet) return false;
      if (!code.wbs) return true;
      const wbs = parsed[2] ?? '';
      return wbs === code.wbs || wbs.startsWith(`${code.wbs}.`);
    });
    if (hits.length) return hits;
  }
  const wanted = fold(asked).replace(/\s+/g, ' ').trim();
  return all.filter(node => fold(node.description).includes(wanted) || fold(node.code).includes(wanted));
}

/** Uma obra com o campo "linha": o cabeçalho curto e as linhas achadas, das mais altas na árvore. */
function budgetLinesReport(report: CostControlReport, readAt: string, asked: string, head: string): string {
  const tree = report.budgetTree;
  const cut = report.cutDate !== null;
  const lines = [`${head} Visão "Por linha do orçamento".`, `Sienge lido em ${readText(readAt)}.`, cutLine(report)];
  if (!tree.nodes.length) return [...lines, 'A leitura do Sienge não trouxe linhas do orçamento desta obra.'].join('\n');
  if (!tree.named) lines.push(UNNAMED_NOTE);
  const found = findBudgetLines(tree, asked);
  const closing = ['', budgetRulesText(tree, cut), 'Valores nominais, sem INCC.'];
  if (!found.length)
    return [
      ...lines,
      '',
      `Nenhuma linha do orçamento com "${asked}" no código ou na descrição. Unidades construtivas da obra: ${tree.nodes
        .map(unit => budgetLabel(unit) || 'Sem linha no orçamento')
        .join(', ')}. Peça pelo código ("UC5 02.001", "02.001.002") ou por parte do nome.`,
      ...closing,
    ].join('\n');
  const order = new Map(found.map((node, index) => [node.key, index]));
  const build = (limit: number, documents: number) => {
    // As mais altas na árvore primeiro (a linha pedida antes das de baixo dela), mostradas na ordem da árvore.
    const shown = [...found]
      .sort((a, b) => a.level - b.level || order.get(a.key)! - order.get(b.key)!)
      .slice(0, limit)
      .sort((a, b) => order.get(a.key)! - order.get(b.key)!);
    const top = Math.min(...shown.map(node => node.level));
    const body = [
      '',
      `Linhas do orçamento com "${asked}" (${found.length}${shown.length < found.length ? `; as ${shown.length} mais altas na árvore` : ''}):`,
    ];
    for (const node of shown) body.push(...budgetNodeLines(node, cut, documents, '  '.repeat(Math.min(node.level - top, 6))));
    if (shown.length < found.length)
      body.push(`… e mais ${found.length - shown.length} linhas mais abaixo: peça um código mais longo ou outra parte do nome.`);
    return [...lines, ...body, ...closing].join('\n');
  };
  let text = '';
  for (const [limit, documents] of LINE_LIMITS) {
    text = build(limit, documents);
    if (text.length <= MAX_CHARS) return text;
  }
  return `${text.slice(0, MAX_CHARS - 60)}\n… (texto cortado: peça um código mais longo.)`;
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
  const askedLine = str(input.linha);
  if (askedLine) return budgetLinesReport(report, report.readAt, askedLine, head);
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
    `Totais da obra: orçado ${costMoneyFull(t.budget)} · ${actual} · comprometido ${costMoneyFull(
      t.committed,
    )} · saldo do comprometido ${costCommittedBalanceFull(t)} · agregado ${costMoneyFull(t.earned)} · IDC dos diretos ${cpiText(t.cpi)} · tendência ${costMoneyFull(t.forecast)} (desvio ${varianceText(t.variance, t.budget)}).`,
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
  const closing: string[] = [];
  const shownHistory = history.slice(-HISTORY_SHOWN);
  if (shownHistory.length > 1)
    closing.push(
      '',
      `Tendência nas últimas fotos semanais: ${shownHistory
        .map(s => `${dmy(s.takenOn)} ${costMoneyShort(s.totals.forecast)} (desvio ${costSignedMoney(s.totals.variance)})`)
        .join('; ')}.`,
    );
  closing.push(
    '',
    'Valores nominais, sem INCC. O detalhe de cada pacote (itens do orçamento e documentos do Sienge) abre com o clique na linha da aba 2.1; o de cada linha do orçamento, com o campo "linha" ou na visão "Por linha do orçamento" da aba 2.1.',
  );

  const build = (limit: number, overShown: number) => {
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
    return [...lines, ...body, ...tail, ...budgetOverview(report.budgetTree, cut, overShown), ...closing].join('\n');
  };
  let text = '';
  for (const [limit, overShown] of PACKAGE_LIMITS) {
    text = build(limit, overShown);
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
