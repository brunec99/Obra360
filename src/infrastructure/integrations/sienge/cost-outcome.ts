import type { CostAppropriation, CostBudgetLine, CostReading, CostSiengeAccount } from '@/domain/cost-control-types';
import type { LocalDate } from '@/domain/lob';
import { addDays } from '@/domain/validation';
import { sharedBudgetCache } from './budget-shared';
import { siengeBulkRequest } from './client';
import { enviarConsumo, novoContador } from './consumo';

/** Leitura do Sienge do Controle de custos (aba 2.1, 19/12/2026, regra 2 de `cost-control-types.ts`): o orçamento ATUAL
 * da obra (as folhas, pelas rotas REST de sempre e pela memória de 15 minutos dividida com a visão Custos e o Estoque)
 * e as parcelas do contas a pagar apropriadas à obra (bulk-data "Parcelas do contas a pagar", `/outcome`, por data de
 * EMISSÃO do título, `selectionType=I`).
 *
 * Janela do `/outcome`. A especificação pública não diz período máximo. Em 19/12/2026, no Sienge da Dreamis
 * (empreendimento 1, Tauá), o Sienge aceitou numa chamada só 2024-01-01 a 2026-01-04 (734 dias) e 2015-01-01 a
 * 2026-12-19 (4.370 dias): 2.011 parcelas, a primeira emitida em 15/08/2025, 4,7 MB em 1,5 s. Por isso UMA chamada por
 * leitura, de `OUTCOME_START` (2018, antes do lançamento de qualquer obra do sistema) até 31 dias depois de hoje (há
 * título com emissão alguns dias à frente do cadastro: 17 das 2.011 parcelas). Quando o período passar dos 4.370 dias
 * já testados (a partir de 2029), `outcomeWindows` divide em janelas seguidas, e cada janela é uma chamada da cota.
 *
 * O orçamento é lido ANTES do bulk: a leitura REST é barata e, se ela falhar, a chamada da cota diária não se perde. */

/** Primeiro dia de emissão pedido ao Sienge. */
export const OUTCOME_START: LocalDate = '2018-01-01';
/** Dias depois de hoje que ainda entram no pedido (emissão um pouco à frente do cadastro). */
export const OUTCOME_AHEAD_DAYS = 31;
/** Maior período (fim − início, em dias) já aceito pelo Sienge numa chamada só, testado em 19/12/2026. */
export const OUTCOME_MAX_WINDOW_DAYS = 4370;

const DAY_MS = 86_400_000;
const daysBetween = (from: LocalDate, to: LocalDate) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

/** Janelas seguidas, sem sobreposição, de `start` a `end` (as duas datas incluídas), cada uma com no máximo
 * `maxDays` dias entre o início e o fim. Puro. */
export function outcomeWindows(
  start: LocalDate,
  end: LocalDate,
  maxDays: number = OUTCOME_MAX_WINDOW_DAYS,
): { startDate: LocalDate; endDate: LocalDate }[] {
  if (end < start) return [];
  const windows: { startDate: LocalDate; endDate: LocalDate }[] = [];
  let from = start;
  while (from <= end) {
    const to = daysBetween(from, end) <= maxDays ? end : addDays(from, maxDays);
    windows.push({ startDate: from, endDate: to });
    from = addDays(to, 1);
  }
  return windows;
}

/** O que ficou de fora numa leitura, para o registro (só números: nenhum credor nem documento vai a log). */
export interface OutcomeSkipped {
  /** Título "em inclusão" (`consistencyStatus` I): ainda não foi salvo no Sienge. */
  inclusion: number;
  /** Parcela sem apropriação nesta obra (`buildingsCosts` vazio ou só de outras obras), e o valor delas. */
  noBuilding: number;
  noBuildingAmount: number;
  /** Parcela inteira cancelada ou substituída (nada sobra para a obra). */
  settled: number;
  /** Linha ilegível (sem título, sem data de emissão, valor que não é número) ou repetida. */
  invalid: number;
}

type Row = Record<string, unknown>;
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter((r): r is Row => !!r && typeof r === 'object') : []);
const text = (value: unknown) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const intOf = (value: unknown) => {
  const n = num(value);
  return n !== null && Number.isInteger(n) ? n : null;
};
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const dateOf = (value: unknown) => {
  const day = typeof value === 'string' ? value.slice(0, 10) : '';
  return DATE.test(day) ? day : null;
};
const cents = (value: number) => Math.round(value * 100) / 100;
const plain = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Baixa que diz "este valor não é desta parcela": CANCELAMENTO (tipo 3; o título ou a previsão foi cancelado) e
 * SUBSTITUIÇÃO (tipo 5; a previsão financeira virou um título de verdade, que vem na mesma leitura com a própria
 * emissão). Nas parcelas do Tauá em 19/12/2026, valor original = saldo + soma das baixas, sempre; nas previsões só
 * havia essas duas baixas, então o comprometido que sobra é exatamente o saldo em aberto da previsão. Sem descontar
 * a substituição, o que já foi medido contaria duas vezes (R$ 9,5 milhões das previsões do Tauá já tinham virado
 * título ou sido canceladas).
 *
 * As demais baixas (pagamento, adiantamento, abatimento de adiantamento) são o título sendo pago: o valor segue
 * sendo custo da obra. O abatimento de adiantamento fica de propósito: a nota abatida e o adiantamento podem estar
 * os dois apropriados à obra (conta duas vezes, R$ 7,3 mil no Tauá), mas o adiantamento muitas vezes não tem
 * apropriação na obra, e descontar o abatimento perderia a nota (R$ 7,6 mil no Tauá). Decisão a rever com o uso. */
function voidsInstallment(payment: Row): boolean {
  const name = plain(text(payment.operationTypeName));
  const id = intOf(payment.operationTypeId);
  return name.startsWith('cancel') || name.startsWith('substitu') || id === 3 || id === 5;
}

/** Reparte o valor da parcela pelas apropriações (percentuais) e arredonda a centavos sem perder o centavo: a
 * diferença do arredondamento vai para a maior parte, e a soma bate com o valor arredondado do conjunto. */
function splitCents(base: number, rates: readonly number[]): number[] {
  const raw = rates.map(rate => (base * rate) / 100);
  const parts = raw.map(cents);
  const total = cents(raw.reduce((sum, value) => sum + value, 0));
  const diff = cents(total - parts.reduce((sum, value) => sum + value, 0));
  if (diff !== 0 && parts.length) {
    let largest = 0;
    for (let i = 1; i < parts.length; i++) if (Math.abs(parts[i]) > Math.abs(parts[largest])) largest = i;
    parts[largest] = cents(parts[largest] + diff);
  }
  return parts;
}

/** Lê a resposta do `/outcome` (`{ data: [...] }`, a lista sozinha ou nulo) e devolve uma apropriação por parcela ×
 * item do orçamento DESTA obra, com o que ficou de fora. Puro.
 *
 * Regras (conferidas nas 2.011 parcelas do Tauá em 19/12/2026):
 * - previsão financeira (`forecastDocument` "S": PCT de contrato de medição, PPC de pedido de compra, PRV) é
 *   COMPROMETIDO; qualquer outro título (NFE, NFSE, REC, FAT, BOL, GUIA, adiantamento…) é REALIZADO (regra 2);
 * - valor da parcela = valor original − baixas de cancelamento e de substituição (`voidsInstallment`); parcela que
 *   zera sai (`settled`);
 * - título "em inclusão" (`consistencyStatus` I) sai: ainda não está salvo. O "incompleto" (N) entra: no Tauá eram 10
 *   parcelas (notas e previsões de pedido), todas com a apropriação de obra completa;
 * - parcela sem apropriação NESTA obra sai (`noBuilding`; no Tauá, 3 parcelas, R$ 15,6 mil: dois adiantamentos
 *   sem vínculo e uma NFS-e de R$ 192 apropriada só no plano financeiro). Apropriação de outra obra no mesmo título não
 *   entra; a desta obra entra com o próprio percentual;
 * - valor de cada apropriação = valor da parcela × percentual ÷ 100, em centavos (`splitCents`); parte zerada sai;
 * - parcela repetida (mesmo título e parcela, em janelas que se tocam) entra uma vez. */
export function readOutcome(raw: unknown, buildingId: number): { appropriations: CostAppropriation[]; skipped: OutcomeSkipped } {
  const list = rowsOf(Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? (raw as Row).data : null);
  const skipped: OutcomeSkipped = { inclusion: 0, noBuilding: 0, noBuildingAmount: 0, settled: 0, invalid: 0 };
  const seen = new Set<string>();
  const out: CostAppropriation[] = [];
  for (const row of list) {
    const billId = intOf(row.billId);
    const installmentId = intOf(row.installmentId);
    const date = dateOf(row.issueDate);
    const original = num(row.originalAmount);
    if (billId === null || installmentId === null || !date || original === null) {
      skipped.invalid++;
      continue;
    }
    const key = `${billId}:${installmentId}`;
    if (seen.has(key)) {
      skipped.invalid++;
      continue;
    }
    seen.add(key);
    if (text(row.consistencyStatus).toUpperCase() === 'I') {
      skipped.inclusion++;
      continue;
    }
    const voided = rowsOf(row.payments)
      .filter(voidsInstallment)
      .reduce((sum, payment) => sum + (num(payment.grossAmount) ?? 0), 0);
    const base = cents(original - voided);
    if (base <= 0) {
      skipped.settled++;
      continue;
    }
    const costs = rowsOf(row.buildingsCosts).filter(cost => intOf(cost.buildingId) === buildingId);
    const usable = costs.filter(cost => {
      const sheetId = intOf(cost.buildingUnitId);
      return sheetId !== null && sheetId > 0 && text(cost.costEstimationSheetId) !== '' && (num(cost.rate) ?? 0) > 0;
    });
    if (!usable.length) {
      skipped.noBuilding++;
      skipped.noBuildingAmount = cents(skipped.noBuildingAmount + base);
      continue;
    }
    const kind = text(row.forecastDocument).toUpperCase() === 'S' ? 'comprometido' : 'realizado';
    const documentType = text(row.documentIdentificationId).replace(/\s+/g, '');
    const documentNumber = text(row.documentNumber);
    const dueDate = dateOf(row.dueDate);
    const origin = text(row.originId);
    const amounts = splitCents(
      base,
      usable.map(cost => num(cost.rate) ?? 0),
    );
    usable.forEach((cost, index) => {
      const amount = amounts[index];
      if (!amount) return;
      out.push({
        kind,
        date,
        ...(dueDate ? { dueDate } : {}),
        sheetId: intOf(cost.buildingUnitId)!,
        wbsCode: text(cost.costEstimationSheetId),
        itemName: text(cost.costEstimationSheetName),
        amount,
        document: [documentType, documentNumber].filter(Boolean).join(' '),
        documentType,
        documentName: text(row.documentIdentificationName),
        creditor: text(row.creditorName),
        billId,
        installmentId,
        ...(origin ? { origin } : {}),
      });
    });
  }
  out.sort((a, b) => a.date.localeCompare(b.date) || a.billId - b.billId || a.installmentId - b.installmentId);
  return { appropriations: out, skipped };
}

/** Só as apropriações de `readOutcome` (o que a leitura grava). Puro. */
export const normalizeOutcome = (raw: unknown, buildingId: number): CostAppropriation[] => readOutcome(raw, buildingId).appropriations;

/** As folhas do orçamento atual no formato da leitura (o código "UC5 02.001.003.002" já vem de `siengeCode`). */
export const costBudgetLines = (lines: readonly CostBudgetLine[]): CostBudgetLine[] =>
  lines.map(({ sheetId, wbsCode, code, description, amount }) => ({ sheetId, wbsCode, code, description, amount }));

/** Uma leitura completa do Sienge para o Controle de custos: o orçamento atual (REST, memória de 15 minutos) e as
 * parcelas apropriadas à obra (bulk-data, uma chamada por janela de `outcomeWindows`, hoje uma só). A contagem das
 * chamadas de dados em massa vai ao painel de consumo com a origem `custos`, mesmo quando a leitura falha. Lança
 * `SiengeError` (com a mensagem para a tela) quando o Sienge recusa ou não responde. */
export async function readCostReading(account: CostSiengeAccount, buildingId: number, today: LocalDate): Promise<CostReading> {
  const startDate = OUTCOME_START;
  const endDate = addDays(today, OUTCOME_AHEAD_DAYS);
  const budget = await sharedBudgetCache().get(buildingId, account);
  const contador = novoContador('custos', account);
  const data: unknown[] = [];
  try {
    for (const window of outcomeWindows(startDate, endDate)) {
      const body = await siengeBulkRequest(
        contador,
        '/outcome',
        {
          ...window,
          selectionType: 'I',
          // Regra 10: valores nominais. O indexador 0 é o "REAL" (sem correção); a data de correção é obrigatória.
          correctionIndexerId: 0,
          correctionDate: today,
          buildingId,
          // Os movimentos bancários de cada pagamento não servem aqui e quase dobram a resposta.
          withBankMovements: false,
        },
        { emptyOn404: true },
      );
      data.push(...rowsOf(body && typeof body === 'object' && !Array.isArray(body) ? (body as Row).data : body));
    }
  } finally {
    await enviarConsumo(contador);
  }
  const { appropriations, skipped } = readOutcome(data, buildingId);
  console.log(
    JSON.stringify({
      level: 'info',
      route: 'custos-sienge',
      at: new Date().toISOString(),
      message: 'Parcelas do contas a pagar lidas.',
      account,
      buildingId,
      installments: data.length,
      appropriations: appropriations.length,
      skipped,
    }),
  );
  return {
    account,
    buildingId,
    readAt: new Date().toISOString(),
    startDate,
    endDate,
    budget: costBudgetLines(budget.lines),
    appropriations,
    // V1.40.1: nomes das unidades construtivas e dos grupos da EAP, para a visão por linha do orçamento.
    sheets: budget.sheets.map(({ id, description }) => ({ id, description })),
    groups: (budget.groups ?? []).map(({ sheetId, wbsCode, description }) => ({ sheetId, wbsCode, description })),
  };
}
