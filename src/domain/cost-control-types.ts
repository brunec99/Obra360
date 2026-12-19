/** Controle de custos da obra (aba 2.1, grupo "2 · Custo", 19/12/2026, pedido do usuário). Contrato compartilhado
 * entre o domínio (`cost-control.ts`), a leitura do Sienge (`infrastructure/integrations/sienge/cost-outcome.ts`),
 * o repositório das fotos semanais, as rotas `/api/custos` e a tela (`src/modules/custos/`).
 *
 * Ideia (palavras do usuário): por linha da Linha de Balanço (o pacote de serviço), o orçado, o realizado e a
 * tendência pelo quanto foi medido, controlado toda semana. Regras aprovadas em 19/12/2026 ("tudo como você
 * recomendou"), numeradas como no modelo:
 *  1. Menu: grupo "2 · Custo" logo abaixo de Prazo, tela 2.1 Controle de custos; Controles de obra vira 3, SST vira 4.
 *  2. Fonte única do Sienge: as parcelas do contas a pagar da obra (bulk-data "Parcelas do contas a pagar",
 *     `/outcome`, por empreendimento), cada uma com a apropriação por item do orçamento (unidade construtiva + código
 *     da EAP + percentual). Título de verdade (nota, medição de contrato, recibo, fatura, guia…) = REALIZADO;
 *     previsão financeira (de contrato de medição ou de pedido de compra, `forecastDocument` "S") = COMPROMETIDO.
 *  3. Data de corte: o realizado que entra no IDC e na tendência é o emitido até a data da última medição fechada
 *     da Linha de Balanço; "realizado até hoje" aparece ao lado.
 *  4. Tendência por pacote: medido 10% ou mais → realizado ÷ % medido; medido abaixo de 10% → o maior entre o orçado
 *     e o realizado + comprometido; pacote 100% medido → realizado + comprometido.
 *  5. Indiretos (item do orçamento repartido entre 10 ou mais pacotes) num bloco próprio, com tendência pelo tempo.
 *  6. Semanal: segunda-feira às 7h (Brasília) o sistema lê o Sienge e grava a foto da semana; a tela avisa quando
 *     a medição tem mais de 7 dias.
 *  7. Liberado por pessoa (como o Estoque).
 *  8. Clique no pacote abre os itens do orçamento e os documentos do Sienge que somam o realizado e o comprometido.
 *  9. Item sem pacote na ligação → "Fora dos pacotes"; apropriação em item que a ligação não alcança → "Sem pacote".
 * 10. Valores nominais (sem INCC) nesta versão.
 *
 * Valores em reais, duas casas. Datas em `LocalDate` ("AAAA-MM-DD", horário de Brasília). */
import type { LocalDate } from './lob';

/** Conta do Sienge (mesmos valores de `SiengeAccount`). */
export type CostSiengeAccount = 'atr' | 'dreamis';

/** Realizado = título emitido; comprometido = previsão financeira (saldo de contrato ou de pedido). */
export type CostAppropriationKind = 'realizado' | 'comprometido';

/** Uma parcela do contas a pagar apropriada a UM item do orçamento (uma parcela com três apropriações vira três). */
export interface CostAppropriation {
  kind: CostAppropriationKind;
  /** Data de emissão do título (`issueDate`): é ela que a data de corte compara. */
  date: LocalDate;
  /** Vencimento da parcela (`dueDate`), para a tela; ausente quando o Sienge não traz. */
  dueDate?: LocalDate;
  /** Unidade construtiva (`buildingUnitId`). */
  sheetId: number;
  /** Código da EAP do item apropriado (`costEstimationSheetId`, ex.: "03.001.002.002"). */
  wbsCode: string;
  /** Nome do item apropriado (`costEstimationSheetName`). */
  itemName: string;
  /** Valor da parcela × percentual da apropriação, duas casas. */
  amount: number;
  /** "NFSE 184", "PCT TAU0030": tipo do documento + número. */
  document: string;
  /** Tipo do documento (`documentIdentificationId` sem espaços): NFE, NFSE, FAT, REC, PCT, PPC… */
  documentType: string;
  /** Nome do tipo ("NOTA FISCAL DE SERVIÇO ELETRONICA", "PREVISÃO FINANCEIRA DE CONTR. DE MED."). */
  documentName: string;
  /** Credor (`creditorName`). */
  creditor: string;
  billId: number;
  installmentId: number;
  /** Origem do título no Sienge (`originId`: ME = medição de contrato, AC = compras, CP = contas a pagar). */
  origin?: string;
}

/** Uma folha do orçamento ATUAL do Sienge da obra (o orçado vem dele, não do valor gravado na ligação). */
export interface CostBudgetLine {
  sheetId: number;
  wbsCode: string;
  /** "UC5 02.001.003.002", o mesmo formato de `siengeCode` e dos códigos de `LobCostItem`. */
  code: string;
  description: string;
  amount: number;
}

/** Uma leitura do Sienge: o orçamento atual e as parcelas apropriadas da obra, na hora em que foi feita. */
export interface CostReading {
  account: CostSiengeAccount;
  buildingId: number;
  /** ISO com fuso (quando a leitura terminou). */
  readAt: string;
  /** Período de emissão pedido ao Sienge. */
  startDate: LocalDate;
  endDate: LocalDate;
  budget: CostBudgetLine[];
  appropriations: CostAppropriation[];
}

/** Regra 4 aplicada a um pacote. */
/** `medido-sem-realizado` (19/12/2026): medido 10% ou mais sem nada realizado até o corte; a conta "realizado ÷ medido"
 * daria zero, então vale o mesmo que o pouco medido (o maior entre orçado e realizado + comprometido). */
export type CostTrendRule = 'concluido' | 'medido' | 'medido-sem-realizado' | 'pouco-medido' | 'sem-medicao';

/** Avisos de um pacote (mostrados como selo na linha). */
export type CostPackageAlert =
  /** O comprometido passa do que falta executar pelo orçado (orçado × (1 − % medido)), com 5% de folga. */
  | 'saldo-maior-que-falta'
  /** Realizado + comprometido já passa do orçado, com 5% de folga (pacote sem orçado: qualquer valor). */
  | 'contratado-acima-do-orcado'
  /** Há realizado acima de 2% do orçado, mas nada medido na data de corte. */
  | 'gasto-sem-medicao';

/** Um documento do Sienge somado num pacote (a parcela repartida pela ligação entra com a fração do pacote). */
export interface CostDocumentShare {
  kind: CostAppropriationKind;
  document: string;
  documentName: string;
  creditor: string;
  date: LocalDate;
  amount: number;
}

/** Um item do orçamento dentro de um pacote (detalhe da regra 8). */
export interface CostItemShare {
  code: string;
  description: string;
  budget: number;
  actual: number;
  committed: number;
}

/** Uma linha da tabela principal: um pacote de serviço da Linha de Balanço (só a parte direta). */
export interface CostPackageRow {
  serviceId: string;
  name: string;
  color: string;
  /** Orçado atual repartido pela ligação. */
  budget: number;
  /** Realizado emitido até a data de corte (regra 3). Sem medição fechada, é o realizado até hoje. */
  actualAtCut: number;
  /** Realizado emitido até hoje. */
  actual: number;
  committed: number;
  /** % medido na data de corte (0 a 1), ponderado pela duração dos blocos do pacote. */
  measured: number;
  /** % medido na medição aberta (rascunho), só para mostrar; nulo sem medição aberta. */
  measuredOpen: number | null;
  /** Valor agregado = orçado × % medido. */
  earned: number;
  /** IDC = valor agregado ÷ realizado até a data de corte; nulo sem realizado ou sem medição. */
  cpi: number | null;
  forecast: number;
  /** Tendência − orçado (positivo = estouro). */
  variance: number;
  rule: CostTrendRule;
  alerts: CostPackageAlert[];
  items: CostItemShare[];
  documents: CostDocumentShare[];
}

/** Um bloco que não é pacote direto: indiretos, fora dos pacotes e sem pacote. */
export interface CostBucket {
  budget: number;
  actualAtCut: number;
  actual: number;
  committed: number;
  forecast: number;
  variance: number;
  items: CostItemShare[];
  documents: CostDocumentShare[];
}

/** Regra 5: os indiretos com tendência pelo tempo. */
export interface CostIndirectBucket extends CostBucket {
  /** Realizado por mês de emissão ("AAAA-MM" → valor), em ordem. */
  monthly: { month: string; amount: number }[];
  /** Média dos últimos 3 meses fechados antes do mês da data de corte (ou de hoje, sem medição). */
  monthlyAverage: number;
  /** Orçado ÷ meses da obra (do início ao término do cronograma atual da Linha de Balanço). */
  monthlyBudget: number;
  /** Meses da data de corte ao término do cronograma (com fração). */
  monthsRemaining: number;
  /** Aviso: média mensal abaixo da metade do orçado por mês (indireto possivelmente apropriado em outro lugar). */
  lowBurn: boolean;
}

export interface CostTotals {
  budget: number;
  actualAtCut: number;
  actual: number;
  committed: number;
  /** Só dos pacotes diretos. */
  earned: number;
  /** IDC dos pacotes diretos (valor agregado ÷ realizado direto até a data de corte). */
  cpi: number | null;
  forecast: number;
  variance: number;
}

/** O que a tela 2.1 mostra (montado na hora, com a Linha de Balanço atual e a última leitura do Sienge). */
export interface CostControlReport {
  /** Sem leitura do Sienge ainda: a tela mostra o botão "Atualizar do Sienge" e nada mais. */
  hasReading: boolean;
  readAt: string | null;
  /** Data de corte (regra 3): a data da última medição fechada; nula sem medição fechada. */
  cutDate: LocalDate | null;
  measurementNumber: number | null;
  /** Dias entre a última medição fechada e hoje; nulo sem medição. */
  measurementAgeDays: number | null;
  /** Regra 6: medição com mais de 7 dias. */
  measurementStale: boolean;
  /** A medição aberta (rascunho) da Linha de Balanço, para o aviso de medição velha nomeá-la; nula sem medição aberta. */
  openMeasurementNumber: number | null;
  openMeasurementDate: LocalDate | null;
  /** Início e término do cronograma atual da Linha de Balanço (para os indiretos). */
  scheduleStart: LocalDate | null;
  scheduleFinish: LocalDate | null;
  totals: CostTotals;
  packages: CostPackageRow[];
  indirect: CostIndirectBucket;
  /** Regra 9: linhas da ligação sem pacote (ex.: piscina, tecnologia). */
  outside: CostBucket;
  /** Regra 9: orçamento e apropriações que a ligação não alcança (item novo ou renumerado no Sienge). */
  unlinked: CostBucket;
  /** Pacotes com algum aviso, para o cartão de alertas. */
  alertCount: number;
}

/** O resumo que fica de cada foto semanal (para o gráfico da tendência semana a semana). */
export interface CostSnapshotSummary {
  /** Dia da foto (segunda-feira da leitura semanal ou o dia do "Atualizar do Sienge"). */
  takenOn: LocalDate;
  readAt: string;
  cutDate: LocalDate | null;
  measurementNumber: number | null;
  totals: CostTotals;
  packages: { serviceId: string; budget: number; actual: number; committed: number; measured: number; forecast: number }[];
  indirect: { budget: number; actual: number; committed: number; forecast: number };
}

/** Constantes das regras (um lugar só, para a tela e o manual citarem os mesmos números). */
export const COST_RULES = {
  /** Regra 4: a partir de 10% medido a tendência é realizado ÷ % medido. */
  measuredMin: 0.1,
  /** Regra 4: 99,9% ou mais conta como concluído. */
  doneMin: 0.999,
  /** Regra 5: item do orçamento repartido entre 10 ou mais pacotes é indireto. */
  indirectMinPackages: 10,
  /** Regra 5: média dos últimos 3 meses fechados. */
  indirectAverageMonths: 3,
  /** Regra 6: medição mais velha que 7 dias. */
  staleMeasurementDays: 7,
  /** Folga do aviso "saldo maior que o que falta" e do "contratado acima do orçado" (5% do orçado do pacote). */
  committedTolerance: 0.05,
  /** Aviso "gasto sem medição" só com realizado acima de 2% do orçado do pacote (19/12/2026: compra antecipada miúda,
   * como a primeira remessa de material, não enche a tela de aviso). Pacote sem orçado avisa com qualquer realizado. */
  noMeasurementSpendMin: 0.02,
  /** "Atualizar do Sienge" no máximo uma vez por hora por obra (a cota do bulk-data é pequena). */
  refreshMinIntervalMs: 60 * 60 * 1000,
} as const;
