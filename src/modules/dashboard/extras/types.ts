import type { DailyEquipmentStatus, DailyShiftKey, DailyWeather } from '@/domain/daily-report';
import type { LocalDate } from '@/domain/entities';
import type { CostPackageAlert, CostTrendRule } from '@/domain/cost-control-types';
import type { ChecklistFrequency } from '@/domain/equipment-checklist';
import type { LobBaselineDuration, LobDuration } from '@/domain/lob-agent-summary';
import type { LobMilestoneSummary } from '@/domain/lob-milestone-report';
import type { LobPerformanceStatus } from '@/domain/lob-performance';
import type { PendingTag } from '@/domain/pending-board';
import type { StockEntryBlock } from '@/domain/stock-entry-report';
import type { PortfolioSafety } from '../portfolio/types';
import type { PresenceBlock } from '../presence-panel';

/** Quadros novos dos dashboards (12/11/2026, modelo aprovado "Dashboards completos e resumo semanal"): Linha de
 * Balanço e legalização (1.1), Quadro de Restrições (1.4), histograma (3.2), produtividade (3.3), segurança
 * (4.1, que a aba 0 não tinha) e checklist de equipamentos (4.2). Este arquivo é o contrato entre o cálculo no
 * servidor (`blocks.ts`, `GET /api/dashboard/extras`), a aba 0, o Dashboard geral e o resumo semanal por e-mail.
 * Só tipos.
 *
 * Regra 3 do modelo: fluxo somado no período (efetivo, produtividade, apontamentos, cards concluídos, checklists
 * feitos) e retrato no fim (cards em aberto e vencidos, IDP, legalização, checklists vencidos). */

/** O intervalo analisado: `start` é a segunda-feira inicial e `end` o sábado final do período dos dashboards. */
export interface ExtrasRange {
  start: LocalDate;
  end: LocalDate;
  today: LocalDate;
}

/** Dias úteis do intervalo com lançamento. Dia útil = segunda a sexta, fora feriado nacional
 * (`src/domain/holidays.ts`). Os dias esperados vão de `start` ao menor entre `end` e a véspera de `today`:
 * o dia de hoje ainda pode ser lançado e não conta como falta. */
export interface WorkdayCoverage {
  expected: number;
  launched: number;
  /** Dias úteis esperados sem lançamento, em ordem (no máximo 31; `missingCount` traz o total). */
  missing: LocalDate[];
  missingCount: number;
}

export interface ExtrasSeriesPoint {
  /** Segunda-feira da semana ("2026-10-26") ou o mês ("2026-10"). */
  key: string;
  /** "26/10" ou "out/26". */
  label: string;
  value: number;
}

/** Histograma (3.2), regra 4: as contas são as da aba (`headcountSummary`). */
export interface HeadcountBlock {
  manDays: number;
  /** Média de pessoas por dia útil lançado no período. */
  dailyAverage: number;
  peak: number;
  peakDay?: LocalDate;
  /** Parcela dos homens-dia que é de empreiteiro (0–1). */
  contractorShare: number;
  coverage: WorkdayCoverage;
  /** Último dia lançado até o fim do período. */
  lastDay?: LocalDate;
  /** Efetivo médio por dia útil, por semana (períodos de até 16 semanas) ou por mês. */
  series: ExtrasSeriesPoint[];
  seriesGrain: 'semana' | 'mes';
  /** Desde 01/12/2026 (premissa "todo dado no Dashboard geral"): TODAS as empresas do período, da que tem mais
   * homens-dia para a que tem menos (até então, só as 5 primeiras; a aba 0 continua mostrando 5). */
  companies: HeadcountRankItem[];
  /** 01/12/2026: TODAS as funções do período (coluna Função da aba 3.2), na mesma ordem. */
  roles: HeadcountRankItem[];
  /** 01/12/2026: linhas do período com "Observação" preenchida (falta, atestado, day off). */
  notes: number;
}

/** Uma empresa ou função do histograma no período (`headcountRanking` do domínio). */
export interface HeadcountRankItem {
  name: string;
  manDays: number;
  /** Dias com a empresa (ou função) presente no período. */
  daysPresent: number;
  /** Média de pessoas nos dias presentes. */
  averagePresent: number;
  /** Maior efetivo num dia. */
  peak: number;
  /** Só nas empresas: próprio (ATR/Takt) ou empreiteiro. Nas funções, sempre `false`. */
  own: boolean;
}

/** Produtividade (3.3), regra 5. */
export interface ProductionBlock {
  entries: number;
  measured: number;
  pending: number;
  manDays: number;
  /** Linhas com produção medida ÷ linhas do período (0–1); ausente sem linha no período. */
  measuredShare?: number;
  coverage: WorkdayCoverage;
  lastDay?: LocalDate;
  /** Desde 01/12/2026: TODOS os serviços medidos do período, por homens-dia (até então, os 12 primeiros; a aba 0
   * mostra 5; o geral pareia por `key` + `unit`). `best`/`worst` = maior e menor produção por homem-dia num
   * lançamento. */
  services: {
    key: string;
    name: string;
    unit: string;
    quantity: number;
    manDays: number;
    perManDay: number;
    measured: number;
    best: number;
    worst: number;
  }[];
  /** 01/12/2026: homens-dia de profissionais e de ajudantes (somam `manDays`). */
  professionals: number;
  helpers: number;
  /** 01/12/2026: TODOS os empreiteiros (coluna Empreiteiro da aba 3.3) com lançamento no período, por homens-dia. */
  contractors: { key: string; name: string; entries: number; measured: number; manDays: number; services: number }[];
  /** 01/12/2026: TODOS os serviços com lançamento ainda a medir no período, por homens-dia. */
  unmeasured: { key: string; name: string; entries: number; manDays: number }[];
  /** 01/12/2026: linhas do período com "Obs." preenchida (trecho, pavimento, motivo de parada). */
  notes: number;
}

/** Diário de Obra (3.4), 01/12/2026 (premissa do usuário: todo dado no Dashboard geral). Fluxo do período: um
 * diário por obra e dia (`daily_reports`); a mão de obra do diário é o histograma, que tem quadro próprio. Desde
 * 14/12/2026, `crew` diz como essa mão de obra foi ao Sienge nos diários enviados. */
export interface DailyBlock {
  /** Diários com data no período, enviados ao Sienge e ainda em rascunho (somam `reports`). */
  reports: number;
  sent: number;
  drafts: number;
  /** Rascunhos cuja última tentativa de envio o Sienge recusou (`lastError` preenchido). */
  failed: number;
  /** Dias úteis com diário (enviado ou rascunho) sobre os esperados, com as mesmas regras do histograma. */
  coverage: WorkdayCoverage;
  /** Último dia com diário até o fim do período. */
  lastDay?: LocalDate;
  /** Último dia com diário ENVIADO ao Sienge até o fim do período. */
  lastSentDay?: LocalDate;
  /** Diários por clima do dia: o pior entre os turnos (Aberto < Chuva leve < Chuva forte < Impraticável); diário
   * sem turno não entra. */
  weather: Record<DailyWeather, number>;
  /** Turnos trabalhados no período, por turno (manhã, tarde, noite). */
  shifts: Record<DailyShiftKey, number>;
  /** Índice pluviométrico somado (mm) e em quantos diários ele foi informado. */
  rainfall: number;
  rainfallDays: number;
  /** Atividades lançadas no período; quantas vieram do curto prazo (`commitmentId`). */
  tasks: number;
  tasksFromPlan: number;
  /** Ocorrências do período e TODOS os tipos, do mais frequente ao menos. */
  events: number;
  eventTypes: { label: string; count: number }[];
  /** Equipamentos: quantidade × dias somada por situação, e TODOS os tipos, do mais usado ao menos. */
  equipment: Record<DailyEquipmentStatus, number>;
  equipmentTypes: { label: string; quantity: number; outOfOrder: number }[];
  /** Fotos dos diários do período e quantas ainda não foram ao Sienge (pendentes ou com erro). */
  photos: number;
  photosPending: number;
  /** Mão de obra no Sienge (14/12/2026, empresa sem ligação): "efetivo na lista × efetivo no Sienge" dos diários
   * enviados do período e as empresas da obra sem ligação agora. Ausente quando nenhum diário do período tem a foto do
   * envio (os enviados antes de 14/12/2026 não têm) e a contagem de empresas sem ligação é nula ou zero: o quadro de
   * um período antigo fica como antes. */
  crew?: DailyCrewBlock;
  /** Responsáveis pelo diário (20/12/2026, migração 0082): quem recebe o lembrete das 10h e das 15h. Ausente = não se
   * sabe (banco sem a 0082 ou falha na leitura): aí o quadro não fala de responsável, nem para dizer que falta. */
  responsibles?: DailyResponsiblesBlock;
}

/** Responsáveis pelo Diário de Obra (20/12/2026, regra 10 do modelo aprovado pelo usuário: "No Dashboard geral, o
 * quadro do Diário ganha a coluna Responsáveis e o aviso 'sem responsável'"). É retrato de hoje, não do período: quem
 * está marcado em Configurações da obra agora. */
export interface DailyResponsiblesBlock {
  /** Quem recebe o lembrete: marcado e pode enviar o diário (`dailyResponsibleBlock` nulo), em ordem alfabética. */
  names: string[];
  /** Marcados que não recebem (perderam a obra, viraram Consulta ou ficaram sem o Diário de Obra 3.4): só a conta. */
  blocked: number;
  /** A obra está ligada a um empreendimento do Sienge (regra 8): só nela há lembrete, e só nela a falta de responsável
   * vira o aviso "sem responsável". Nulo = a ligação não pôde ser lida. */
  siengeLinked: boolean | null;
}

/** Uma empresa (ou função, na obra com a mão de obra por função) nas listas da mão de obra no Sienge: o nome como o
 * diário guardou e as pessoas·dia somadas nos diários do período. */
export interface DailyCrewCompany {
  name: string;
  personDays: number;
}

/** Como a mão de obra dos diários ENVIADOS do período foi ao Sienge, pela foto do envio (`daily_reports.sent_crews`,
 * migração 0077, `SiengeCrewLine`), desde 14/12/2026. Números em pessoas·dia (as pessoas de cada diário, somadas), só
 * dos diários com a foto. Caso que motivou: no Blentt, de 02 a 14/12/2026, os diários saíram com 18 a 25 pessoas a
 * menos que a lista de presença, porque os nomes do portal não batiam com os tipos de equipe. */
export interface DailyCrewBlock {
  /** Diários enviados do período com a foto da mão de obra no envio. */
  reports: number;
  /** Pessoas na lista no envio (todas as linhas da foto) = `toSienge` + `excluded`. */
  listed: number;
  /** As que foram ao Sienge: por ligação feita à mão, nome igual ou coringa. */
  toSienge: number;
  /** Das que foram, as que foram no coringa da conta (último caso, provisório). */
  wildcard: number;
  /** As que ficaram de fora: sem ligação, sem nome igual e sem coringa. */
  excluded: number;
  /** % das pessoas da lista que foram ao Sienge (0–100, uma casa); ausente sem pessoa na lista. */
  share?: number;
  /** TODAS as empresas que ficaram de fora e as que foram no coringa, pareadas pelo nome sem acento nem caixa, da que
   * tem mais pessoas·dia para a que tem menos. */
  excludedCompanies: DailyCrewCompany[];
  wildcardCompanies: DailyCrewCompany[];
  /** Empresas (ou funções) da lista de presença da obra sem ligação com o Sienge AGORA (`sienge_unlinked_companies`,
   * mantida pelo agendador com os últimos 30 dias): retrato de hoje, não do período. O coringa não conta como
   * ligação. Nulo sem a tabela (0077) ou com erro na leitura. */
  unlinkedCompanies: number | null;
}

/** Quadro de Restrições (1.4), regra 6. O retrato é no menor entre o fim do período e hoje (`asOf`): card em
 * aberto = criado até lá e não fechado até lá. O status de um card aberto é o atual (o quadro não guarda o
 * histórico de colunas de um jeito que se reconstrua por data). */
export interface RestrictionsBlock {
  asOf: LocalDate;
  open: number;
  byStatus: { todo: number; doing: number; paused: number };
  /** Abertos com a entrega antes de `asOf`. */
  overdue: number;
  /** Ainda em "A fazer", com o "começar até" antes de `asOf` e a entrega ainda não vencida. */
  startOverdue: number;
  /** Concluídos, cancelados e criados dentro do período. */
  doneInPeriod: number;
  cancelledInPeriod: number;
  createdInPeriod: number;
  /** Até 5 responsáveis com mais cards em aberto. */
  byResponsible: { name: string; open: number; overdue: number }[];
  /** Desde 01/12/2026 (etiqueta obrigatória da restrição): os cards em aberto em `asOf` por etiqueta, com os
   * vencidos de cada uma (mesma regra de vencido de `overdue`). As quatro etiquetas saem SEMPRE, na ordem de
   * `PENDING_TAGS`, mesmo com zero, para a comparação entre obras e períodos ficar estável; "Sem etiqueta" (os cards
   * criados antes da etiqueta) vem por último e só quando algum card em aberto não tem etiqueta. Somam `open` e
   * `overdue`. */
  byTag: RestrictionTagCount[];
}

/** Uma etiqueta do Quadro de Restrições no retrato (01/12/2026): os cards em aberto com ela e, deles, os vencidos. */
export interface RestrictionTagCount {
  /** `null` = "Sem etiqueta". */
  tag: PendingTag | null;
  /** O texto curto do chip e do filtro do quadro (`PENDING_TAG_LABELS`: MAT, MO, SST, Método) ou `NO_TAG_LABEL`. */
  label: string;
  open: number;
  overdue: number;
}

/** Linha de Balanço (1.1), regra 7: o IDP da última medição fechada até o fim do período e, desde 02/12/2026, as
 * durações da linha de base e do planejamento. Nunca traz valor em reais.
 *
 * 22/12/2026 (regra do usuário: "IDP = % físico real ÷ % físico planejado da linha de base"): sem linha de base manual
 * não há IDP (`status` `no-baseline`, sem real, planejado nem medição); com IDP, `baselineName` sempre vem. */
export interface LobBlock {
  status: LobPerformanceStatus;
  idp?: number;
  /** % físico real e planejado (0–100) na data da medição. */
  real?: number;
  planned?: number;
  measurementDate?: LocalDate;
  measurementNumber?: number;
  weighting: 'cost' | 'duration';
  baselineName?: string;
  /** IDP sobre o previsto (12/12/2026): % físico previsto na data da medição pelo cronograma ATUAL (0–100), no mesmo
   * peso, e o real ÷ esse previsto. Vem sempre que há medição fechada (desde 22/12/2026 toda medição é comparada com a
   * linha de base, então o segundo índice nunca repete o IDP). `idpCurrent` falta quando o cronograma atual não previa
   * nada até a data. Informação secundária: a cor, a ordem, o pior IDP e as obras atrasadas seguem só o `idp`. */
  current?: number;
  idpCurrent?: number;
  /** Duração do plano atual (02/12/2026, cartão "Duração do planejamento" da aba 1.1): do menor início ao último
   * dia trabalhado dos blocos, em meses corridos. É o plano de hoje, não o do fim do período (a Linha de Balanço não
   * guarda versões). Sempre presente quando o bloco existe; opcional para respostas antigas. */
  planDuration?: LobDuration;
  /** Duração da linha de base do IDP (a mesma de `baselineName`), com o nome; ausente sem linha de base manual. */
  baselineDuration?: LobBaselineDuration;
  /** Marcos (16/12/2026, pedido da Giovanna, regra 20 do modelo): os próximos em aberto (até cinco, depois "e mais N"),
   * os atrasados e os cumpridos no período, na data de referência do quadro (o fim do período, ou hoje se ele ainda
   * não chegou). Ausente na obra sem marco. Marco não pesa: nada daqui entra no real, no planejado nem no IDP. */
  milestones?: LobMilestoneSummary;
}

/** Custo (01/12/2026, pedido do usuário "prazo, custo, qualidade e SST"): o orçamento apropriado nos pacotes da
 * visão Custos da Linha de Balanço (`lob_cost_items`) e o valor agregado na última medição fechada até o fim do
 * período. Os reais seguem a regra da visão Custos: o papel consulta (`viewer`) nunca os recebe, e para ele
 * `money` não vem (só percentuais e contagens). A obra sem bloco na Linha de Balanço e sem item de custo não tem
 * o bloco (`absent`). */
export interface CostBlock {
  /** O estado do IDP da mesma Linha de Balanço (22/12/2026): diz por que não há real × planejado (`no-baseline` = sem
   * linha de base manual; `no-measurement` = sem medição fechada). Opcional para respostas antigas. */
  status?: LobPerformanceStatus;
  /** Pacotes com blocos na Linha de Balanço e quantos deles têm orçamento próprio apropriado (os outros, no peso por
   * custo, pesam só a parte do indireto). */
  services: number;
  servicesWithCost: number;
  /** Itens do orçamento ainda sem pacote (não apropriados). */
  unassignedItems: number;
  /** Peso do avanço físico (22/12/2026, regra do usuário): custo sempre que algum pacote com blocos tem orçamento
   * apropriado; duração só na obra sem orçamento apropriado (ou com ele somando zero). */
  weighting: 'cost' | 'duration';
  /** % físico real e planejado (0–100) na última medição fechada até o fim do período, no peso vigente, com o
   * planejado pela linha de base; ausentes sem medição fechada ou sem linha de base manual. */
  real?: number;
  planned?: number;
  measurementDate?: LocalDate;
  measurementNumber?: number;
  /** Obra ligada a um empreendimento do Sienge (Configurações da obra → Orçamento do Sienge). */
  siengeLinked: boolean;
  /** Em reais; ausente para o papel consulta. */
  money?: {
    /** Orçamento apropriado nos pacotes com blocos e o valor dos itens sem pacote. */
    budget: number;
    unassigned: number;
    /** Valor agregado = orçamento × % real; valor planejado = orçamento × % planejado (só com medição, linha de base e
     * peso por custo; desde 22/12/2026 também com orçamento parcial). Desvio = agregado − planejado. */
    earned?: number;
    plannedValue?: number;
  };
}

/** Controle de custos (aba 2.1, grupo "2 · Custo", 19/12/2026; regras 1 a 10 em `domain/cost-control-types.ts`): o
 * orçado atual do Sienge, o realizado e o comprometido (parcelas do contas a pagar apropriadas) e a tendência pelo
 * quanto foi medido, por pacote da Linha de Balanço. Não é o `CostBlock` (visão Custos da 1.1): este vem da leitura
 * do Sienge gravada em `cost_snapshots` (migração 0081). Só para quem tem o módulo `custos` (admin sempre): a célula
 * nem vem para os outros, então nenhum real sai do servidor.
 *
 * Duas bases, ditas em `basis`:
 * - `tela`: montado agora como a aba 2.1 (Linha de Balanço atual + última leitura do Sienge), na aba 0 quando o
 *   período chega a hoje. Traz os pacotes de maior estouro com a regra da tendência e os avisos;
 * - `foto`: o resumo da última foto gravada até o fim do período (Dashboard geral, resumo semanal, aba 0 de um período
 *   passado). A foto não guarda os avisos nem a regra de cada pacote: só os números. */
export interface CostControlBlock {
  basis: 'tela' | 'foto';
  /** Dia da foto usada (na `tela`, o da última leitura) e quando o Sienge foi lido (ISO). */
  takenOn: LocalDate;
  readAt: string;
  /** Origem da foto: o botão "Atualizar do Sienge" ou a leitura de segunda-feira às 7h. */
  source?: 'manual' | 'semanal';
  /** Data de corte (regra 3) = a última medição fechada; nula sem medição fechada. */
  cutDate: LocalDate | null;
  measurementNumber: number | null;
  /** Dias da medição de corte até `asOf` (hoje na `tela`, o dia da foto na `foto`); nulo sem medição. */
  measurementAgeDays: number | null;
  /** Regra 6: medição com mais de 7 dias em `asOf`. */
  measurementStale: boolean;
  asOf: LocalDate;
  /** Totais da obra (todos os blocos; agregado e IDC só dos pacotes diretos). */
  totals: CostControlTotals;
  /** Pacotes diretos com dinheiro (linhas da tabela da 2.1). */
  packages: number;
  indirect: { budget: number; actual: number; committed: number; forecast: number };
  /** Os pacotes com maior estouro (tendência − orçado positiva), do maior para o menor, até 5. Na `foto` só quando
   * os nomes dos pacotes puderam ser lidos (aba 0); sem regra nem avisos. */
  topOverruns?: CostControlPackage[];
  /** Itens do orçamento com a etiqueta "acima do orçado" da visão "Por linha do orçamento" (V1.40.1: realizado +
   * comprometido passa do orçado com 5% de folga). Na `tela`, da árvore montada agora; na `foto`, o que ela gravou;
   * nulo na foto de antes da V1.40.1, que não guardava a contagem. */
  overBudgetItems: number | null;
  /** Só na `tela`: pacotes com algum aviso e a contagem de cada aviso. */
  alertCount?: number;
  alerts?: { 'saldo-maior-que-falta': number; 'contratado-acima-do-orcado': number; 'gasto-sem-medicao': number };
  /** Só na `tela`: o aviso de gasto baixo dos indiretos (média mensal abaixo da metade do orçado por mês). */
  indirectLowBurn?: boolean;
  /** Só na `tela`: orçado e realizado + comprometido fora dos pacotes e sem pacote (regra 9). */
  outside?: { budget: number; spent: number };
  unlinked?: { budget: number; spent: number };
  /** A foto anterior a `takenOn`, para a variação da tendência; ausente sem foto anterior. */
  previous?: { takenOn: LocalDate; forecast: number; variance: number };
}

/** Os totais de `CostTotals` (`domain/cost-control-types.ts`), repetidos aqui para o contrato dos quadros. */
export interface CostControlTotals {
  budget: number;
  actualAtCut: number;
  actual: number;
  committed: number;
  earned: number;
  cpi: number | null;
  forecast: number;
  variance: number;
}

/** Um pacote no quadro (os de maior estouro). */
export interface CostControlPackage {
  serviceId: string;
  name: string;
  budget: number;
  forecast: number;
  variance: number;
  /** % medido na data de corte (0 a 1). */
  measured: number;
  /** Regra da tendência (regra 4) e avisos; só na `tela`. */
  rule?: CostTrendRule;
  alerts?: CostPackageAlert[];
}

/** Gantt de legalização (1.1), regra 7. Calculado no cliente (e no servidor da Claudia) a partir do planejamento
 * já carregado, por `buildLegalizationBlock` (`legalization.ts`). */
export interface LegalizationBlock {
  /** Marcos da legalização concluídos e no total. */
  milestones: { done: number; total: number };
  /** Tarefas (folhas) com término previsto antes da data e menos de 100%. */
  late: number;
  tasks: { done: number; total: number };
  next?: { name: string; date: LocalDate };
  deliveryDate?: LocalDate;
  forecast?: LocalDate;
  /** Dias úteis entre a entrega contratual e a prevista; positivo = atraso. */
  lateDays: number;
}

/** Checklist de equipamentos (4.2), regra 8. O quadro de vencidos é sempre o de hoje (a aba não tem retrato por
 * data); inspeções e não conformidades são as do período. */
export interface ChecklistBlock {
  equipment: number;
  /** Checklists devidos hoje (diário de hoje, semanal desta semana, mensal deste mês) e quantos faltam. */
  due: number;
  pending: number;
  /** Até 6 dos que faltam, com os ids que o link do preenchimento usa (09/12/2026, pedido da equipe de SST). */
  pendingList: { equipmentId: string; modelId: string; equipment: string; model: string; frequency: ChecklistFrequency }[];
  runsInPeriod: number;
  /** Inspeções do período com alguma não conformidade e o total de itens não conformes nelas. */
  runsWithNonConformity: number;
  nonConformities: number;
}

/** Uma célula da resposta: pronta, sem dado (a obra nunca usou o módulo, ou nada até o fim do período),
 * migração ausente, ou erro. Célula ausente do objeto = a pessoa não tem o módulo. */
export type ExtrasCell<T> = { kind: 'ready'; data: T } | { kind: 'absent' } | { kind: 'unavailable' } | { kind: 'error'; message: string };

export interface WorkExtras {
  workId: string;
  headcount?: ExtrasCell<HeadcountBlock>;
  production?: ExtrasCell<ProductionBlock>;
  restrictions?: ExtrasCell<RestrictionsBlock>;
  lob?: ExtrasCell<LobBlock>;
  /** Custo (orçamento e valor agregado), desde 01/12/2026. */
  cost?: ExtrasCell<CostBlock>;
  checklist?: ExtrasCell<ChecklistBlock>;
  /** Diário de Obra (3.4), desde 01/12/2026. */
  daily?: ExtrasCell<DailyBlock>;
  /** Lista de presença (Histograma 3.2), desde 03/12/2026; só quando a leitura pede (`includePresence`). O bloco e as
   * contas estão em `../presence-panel.ts`. */
  presence?: ExtrasCell<PresenceBlock>;
  /** Só quando a leitura pede (`includeSafety`): a aba 0 pede; o Dashboard geral já recebe a segurança pela
   * rota `GET /api/dashboard/obras`. */
  safety?: ExtrasCell<PortfolioSafety>;
  /** Entradas de nota do Estoque (3.5), desde 07/12/2026 (regra 15 da entrada de nota): os números da obra no período,
   * as divergências por fornecedor e todas as entradas dele (`StockEntryBlock`, `domain/stock-entry-report.ts`). Só
   * quando a leitura pede (`includeStockEntries`, a aba 0) e para quem tem o módulo Estoque; `absent` = nenhuma
   * entrada registrada no período; `unavailable` = falta a migração 0069. */
  stockEntries?: ExtrasCell<StockEntryBlock>;
  /** Controle de custos (2.1), desde 19/12/2026: só para quem tem o módulo `custos`; `absent` = a obra nunca leu o
   * Sienge na 2.1 (nenhuma foto até o fim do período); `unavailable` = falta a migração 0081. */
  costControl?: ExtrasCell<CostControlBlock>;
}

/** Resposta de `GET /api/dashboard/extras?de=&ate=[&obra=][&seguranca=1][&entradas=1]`. Os blocos já vêm calculados para o
 * intervalo: uma obra de dois anos tem mais de dez mil linhas de efetivo, que não precisam ir ao navegador. */
export interface DashboardExtrasResponse {
  range: ExtrasRange;
  works: WorkExtras[];
}

/** O que cada módulo novo precisa em `WorkExtras` (o módulo `balanco` junta `lob` e a legalização do cliente). */
export type ExtrasKey =
  | 'headcount'
  | 'production'
  | 'restrictions'
  | 'lob'
  | 'cost'
  | 'checklist'
  | 'daily'
  | 'presence'
  | 'safety'
  | 'stockEntries'
  | 'costControl';
