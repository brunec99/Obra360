import type { LocalDate } from '@/domain/entities';
import type { FvsNcTally, HubLinkCount } from '@/domain/fvs-ncs-week';
import type { LongTermPlanDocument } from '@/domain/long-term-plan';
import type { SafetyItem, SafetyType } from '@/domain/safety';
import type { TerminalityData } from '@/domain/terminality';
import type { DailyEquipmentStatus, DailyShiftKey, DailyWeather } from '@/domain/daily-report';
import type { CostControlPortfolio } from '../cost-control-block';
import type {
  ChecklistBlock,
  CostBlock,
  CostControlBlock,
  DailyBlock,
  HeadcountBlock,
  LegalizationBlock,
  LobBlock,
  ProductionBlock,
  RestrictionsBlock,
  RestrictionTagCount,
} from '../extras/types';
import type { KpiCard, PortfolioModule, Segment, Tone } from '../model';
import type { PresenceBlock, PortfolioPresence } from '../presence-panel';
import type { DashboardPeriod, PeriodContext, PeriodSelection } from '../period';
import type { BucketPpc } from '../period-views';
import type { WagonStatusCount } from '../wagons-panel';

/** Dashboard geral (04/11/2026, modelo aprovado "Dashboard geral e escalas de tempo"): os quadros do dashboard
 * para todas as obras liberadas para a pessoa, lado a lado, no período escolhido. Este arquivo é o contrato
 * entre o cálculo (`extract.ts`, `aggregate.ts`, `use-portfolio-data.ts`) e a tela/impressão
 * (`portfolio-overview.tsx`, `portfolio-print.tsx`). Só tipos. */

export interface PortfolioWork {
  id: string;
  name: string;
  code: string;
}

/** Estado de um módulo numa obra: pronto, sem dado (com o motivo do "—"), carregando, com erro, ou escondido
 * (a pessoa não pode abrir o módulo ou desmarcou o quadro). */
export type PortfolioCellStatus =
  { kind: 'ready' } | { kind: 'absent'; reason: string } | { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'hidden' };

export interface PortfolioShort {
  current: BucketPpc;
  previous?: BucketPpc;
  /** Diferença em p.p. entre os valores arredondados do período e do anterior. */
  delta?: number;
  /** PPC geral desde a primeira semana até o fim do período (semanas apuradas, somando linhas). */
  overall: { planned: number; fulfilled: number; closedWeeks: number; percent?: number };
  /** Menos de 4 semanas apuradas até o fim do período: "em início", sem posição (regra 11). */
  early: boolean;
  /** Posição pelo PPC do período entre as obras com PPC e fora de "em início" (1 = maior PPC). */
  position?: number;
  /** As colunas da série (os baldes de `period.series`), na mesma ordem. */
  series: BucketPpc[];
  /** Linhas com Não nas semanas do período, por causa. */
  causes: { cause: string; total: number }[];
  /** Linhas das semanas apuradas do período por empresa (coluna Empresa; `key` sem acento nem caixa). */
  companies: { name: string; key: string; planned: number; fulfilled: number }[];
  /** NCs da FVS programadas no período (10/12/2026, pendência C2 da etapa 1): as linhas ligadas a uma NC em todas as
   * semanas do período (apuradas ou não), no recorte de empreiteiro, com Sim e Não. Ausente em linha montada à mão. */
  fvsNcs?: FvsNcTally;
}
export interface PortfolioLongTerm {
  /** Acumulado medido (última medição até o sábado final) e planejado no sábado final. */
  measured?: number;
  planned: number;
  /** Medido − planejado em p.p. */
  delta?: number;
  /** Avanço dentro do período, em p.p. */
  measuredGain?: number;
  plannedGain: number;
  lastMeasurement?: LocalDate;
  /** Prazo do plano vivo contra a linha de base, em dias (positivo = atraso). */
  slip?: number;
  plannedSource: 'baseline' | 'plan';
}
export interface PortfolioWagons {
  total: number;
  byStatus: WagonStatusCount[];
  taktOverdue: number;
  restrictionsOverdue: number;
  restrictionsResolved: number;
  openDebts: number;
}
export interface PortfolioMedium {
  planName: string;
  planMonth: string;
  planMonthLabel: string;
  done: number;
  inProgress: number;
  notStarted: number;
  late: number;
  /** Variação do término do plano contra a linha de base, em dias úteis; ausente sem linha de base. */
  finishVariance?: number;
  overloaded: number;
}
export interface PortfolioTerminality {
  /** Em aberto no sábado final e na véspera do período. */
  open: number;
  openAtStart: number;
  /** Abertas e resolvidas dentro do período. */
  opened: number;
  resolved: number;
  /** % resolvidas desde a primeira pendência até o sábado final, como a aba 5 exibe. */
  percentLabel: string;
  averageDaysToResolve?: number;
  openByContractor: { label: string; count: number; none?: boolean }[];
}

/** Segurança do trabalho (aba 6) de uma obra no período (modelo aprovado em 06/11/2026). Regra 3: fluxo no
 * período (feitos pela data do apontamento, finalizados pela data de correção, os dois entre a segunda-feira
 * inicial e o sábado final) e retrato no sábado final (em aberto: apontado até ele e não corrigido até ele).
 * Regra 5: o histórico importado da planilha conta igual. Sem empreiteiro (regra 10): a vistoria não registra
 * empresa. */
export interface PortfolioSafety {
  /** Em aberto no sábado final e na véspera do período (o domingo antes da segunda-feira inicial). */
  open: number;
  openAtStart: number;
  /** Em aberto no sábado final há mais de 7 dias; os dias contam até o sábado final, ou até hoje quando o
   * período ainda está em andamento. */
  openOver7: number;
  /** Feitos (data do apontamento) e finalizados (data de correção) dentro do período. */
  opened: number;
  resolved: number;
  /** Média de dias para resolver dos finalizados no período, sem arredondar (o geral pondera pelos finalizados). */
  averageDaysToResolve?: number;
  /** Feitos no período por consequência, na ordem de `SAFETY_CONSEQUENCES` (Morte → Autuação/Multa). */
  byConsequence: number[];
  /** Feitos no período por tipo, do mais frequente ao menos; `key` = id do tipo ou `NONE` (sem tipo). */
  byType: { key: string; label: string; count: number }[];
  /** Risco de morte (consequência "Morte"), pedido da equipe de SST em 23/11/2026. */
  death: PortfolioSafetyDeath;
}

/** Os apontamentos com risco de morte de uma obra: o retrato do sábado final e os finalizados no período. */
export interface PortfolioSafetyDeath {
  /** Em aberto no sábado final. */
  open: number;
  /** Há quantos dias o mais antigo deles está aberto (até o sábado final, ou até hoje no período em andamento);
   * ausente sem nenhum aberto. */
  oldestOpenDays?: number;
  /** Finalizados no período (data de correção) e a média de dias que levaram, sem arredondar. */
  resolved: number;
  averageDaysToResolve?: number;
}

/** Linha de Balanço e legalização (1.1) de uma obra (12/11/2026, regra 7): o IDP vem da rota dos quadros novos
 * e a legalização do planejamento já carregado; o quadro existe com qualquer um dos dois. */
export interface PortfolioBalance {
  lob?: LobBlock;
  legalization?: LegalizationBlock;
}

/** Uma linha do comparativo (regra 10). Bloco ausente: ver `status` daquele módulo. */
export interface PortfolioRow {
  work: PortfolioWork;
  /** Segunda-feira da primeira semana com linha no curto prazo; ausente se a obra não tem linha. */
  firstWeek?: LocalDate;
  /** O pior estado entre os indicadores, como no cartão da lista de obras. */
  state: Tone;
  stateLabel: string;
  status: Record<PortfolioModule, PortfolioCellStatus>;
  short?: PortfolioShort;
  longTerm?: PortfolioLongTerm;
  wagons?: PortfolioWagons;
  medium?: PortfolioMedium;
  terminality?: PortfolioTerminality;
  safety?: PortfolioSafety;
  /** Quadros de 12/11/2026 (modelo "Dashboards completos e resumo semanal"), já calculados para o período pela
   * rota `GET /api/dashboard/extras`; os tipos são os do contrato `../extras/types`. */
  balance?: PortfolioBalance;
  restrictions?: RestrictionsBlock;
  headcount?: HeadcountBlock;
  production?: ProductionBlock;
  checklist?: ChecklistBlock;
  /** Diário de Obra (3.4), desde 01/12/2026 (premissa do usuário: todo dado no Dashboard geral). */
  daily?: DailyBlock;
  /** Custo (1.1, visão Custos da Linha de Balanço), desde 01/12/2026 (pedido "prazo, custo, qualidade e SST"). Os
   * reais (`money`) não vêm para o papel consulta. */
  cost?: CostBlock;
  /** Controle de custos (2.1), desde 19/12/2026: a última foto semanal da obra até o fim do período, só para quem tem
   * o módulo `custos` (sem ele a rota nem manda a célula, e o campo fica ausente). */
  costControl?: CostControlBlock;
  /** Lista de presença (3.2), desde 03/12/2026 (premissa do usuário: todo dado no Dashboard geral). */
  presence?: PresenceBlock;
  /** Empreiteiros ligados ao Hub (10/12/2026, pendência C5 da etapa 1): empresas do cadastro "Empreiteiros e equipes"
   * sem mão de obra própria e, delas, as ligadas ao empreiteiro do portal; retrato de hoje, da rota do geral. Ausente =
   * sem a migração 0074, leitura com falha ou quadro do curto prazo escondido ("—"). */
  hubLinks?: HubLinkCount;
}

export interface PortfolioTotals {
  works: number;
  short: {
    planned: number;
    fulfilled: number;
    percent?: number;
    previousPercent?: number;
    /** Diferença em p.p. sobre os valores arredondados. */
    delta?: number;
    /** Obras com PPC no período. */
    withPpc: number;
    below70: PortfolioWork[];
    overallPercent?: number;
    /** NCs da FVS programadas no período, somando as obras com curto prazo. */
    fvsNcs: FvsNcTally;
  };
  /** Empreiteiros ligados ao Hub somando as obras que têm a conta (`works`). */
  hubLinks: HubLinkCount & { works: number };
  longTerm: { withMeasurement: number; behind: number; worst?: { work: PortfolioWork; delta: number } };
  wagons: {
    works: number;
    taktOverdue: number;
    taktWorks: number;
    restrictionsOverdue: number;
    restrictionsWorks: number;
    restrictionsResolved: number;
  };
  medium: { works: number; late: number; lateWorks: number };
  terminality: { works: number; open: number; openAtStart: number; opened: number; resolved: number; averageDaysToResolve?: number };
  safety: {
    works: number;
    open: number;
    openAtStart: number;
    openOver7: number;
    /** Obras com algum aberto há mais de 7 dias. */
    worksOver7: number;
    opened: number;
    resolved: number;
    /** Média ponderada pelos finalizados de cada obra. */
    averageDaysToResolve?: number;
    /** Soma das obras, na ordem de `SAFETY_CONSEQUENCES`. */
    byConsequence: number[];
    /** Risco de morte somando as obras: `works` = obras com algum em aberto; `oldestOpenDays` é o mais antigo
     * entre todas, na obra `oldestWork`; a média pondera pelos finalizados de cada obra. */
    death: PortfolioSafetyDeath & { works: number; oldestWork?: PortfolioWork };
  };
  /** Histograma (3.2): o efetivo médio das obras somado e os dias úteis lançados sobre os esperados. */
  headcount: {
    works: number;
    /** Soma do efetivo médio por dia útil de cada obra. */
    dailyAverage: number;
    manDays: number;
    /** Homens-dia de empreiteiro ÷ homens-dia, somando as obras (0–1); ausente sem homens-dia. */
    contractorShare?: number;
    launched: number;
    expected: number;
    /** Obras que lançaram em todos os dias úteis esperados (e tinham algum dia esperado). */
    worksComplete: number;
    /** Linhas do período com "Observação" preenchida, somando as obras (01/12/2026). */
    notes: number;
  };
  /** Produtividade (3.3): a parcela medida é ponderada pelas linhas (Σ medidas ÷ Σ linhas). */
  production: {
    works: number;
    entries: number;
    measured: number;
    manDays: number;
    measuredShare?: number;
    launched: number;
    expected: number;
    worksComplete: number;
    /** Homens-dia de profissionais e de ajudantes e linhas com "Obs.", somando as obras (01/12/2026). */
    professionals: number;
    helpers: number;
    notes: number;
  };
  /** Quadro de Restrições (1.4). */
  restrictions: {
    works: number;
    open: number;
    overdue: number;
    /** Obras com algum card vencido. */
    overdueWorks: number;
    startOverdue: number;
    doneInPeriod: number;
    createdInPeriod: number;
    /** Os cards em aberto por etiqueta somando as obras (01/12/2026), como no bloco de cada obra: MAT, MO, SST e
     * Método sempre (com alguma obra com o quadro), "Sem etiqueta" por último e só quando tem card em aberto. */
    byTag: PortfolioRestrictionTag[];
  };
  /** Linha de Balanço e legalização (1.1): o IDP não se soma entre obras. */
  balance: {
    works: number;
    /** Obras com IDP calculado e, delas, quantas abaixo de 1,00. */
    withIdp: number;
    behind: number;
    worst?: { work: PortfolioWork; idp: number };
    /** Obras com Gantt de legalização e as tarefas atrasadas somadas. */
    legalizationWorks: number;
    legalizationLate: number;
  };
  /** Checklist de equipamentos (4.2): devidos e vencidos são os de hoje. */
  checklist: {
    works: number;
    equipment: number;
    due: number;
    pending: number;
    /** Obras com algum checklist vencido. */
    pendingWorks: number;
    runsInPeriod: number;
    runsWithNonConformity: number;
    nonConformities: number;
  };
  /** Custo (01/12/2026): os reais só somam as obras que os trazem (`money`; o papel consulta não recebe nenhum). */
  cost: {
    works: number;
    /** Obras com os reais e, delas, as que têm valor agregado e planejado (medição fechada e peso por custo). */
    withMoney: number;
    budget: number;
    unassigned: number;
    withEarned: number;
    earned: number;
    plannedValue: number;
    /** Obras com % real e planejado (medição fechada) e, delas, quantas atrás do planejado. */
    withMeasurement: number;
    behind: number;
    services: number;
    servicesWithCost: number;
    unassignedItems: number;
    siengeLinked: number;
    /** Obras com o bloco e nenhum pacote com custo apropriado. */
    withoutCost: PortfolioWork[];
  };
  /** Diário de Obra (3.4), 01/12/2026: tudo somado entre as obras; os dias com diário são Σ/Σ, como no histograma. */
  daily: {
    works: number;
    reports: number;
    sent: number;
    drafts: number;
    failed: number;
    launched: number;
    expected: number;
    /** Obras com diário em todos os dias úteis esperados (e com algum dia esperado). */
    worksComplete: number;
    weather: Record<DailyWeather, number>;
    shifts: Record<DailyShiftKey, number>;
    rainfall: number;
    rainfallDays: number;
    tasks: number;
    tasksFromPlan: number;
    events: number;
    equipment: Record<DailyEquipmentStatus, number>;
    photos: number;
    photosPending: number;
    /** Mão de obra no Sienge (14/12/2026), somando as obras com a seção `crew` do bloco: diários enviados com a foto do
     * envio e pessoas·dia na lista, ao Sienge, no coringa e de fora; empresas sem ligação agora, somando as obras cuja
     * contagem se sabe (`unlinkedKnown`), e em quantas obras há alguma (`unlinkedWorks`). */
    crew: PortfolioDailyCrewTotals;
    /** Responsáveis pelo diário (20/12/2026): em quantas obras com o bloco se sabe quem é responsável (zero = banco sem a
     * migração 0082, e o quadro não fala de responsável) e as obras ligadas ao Sienge em que ninguém recebe o lembrete. */
    responsibles: { known: number; without: PortfolioWork[] };
  };
}

/** Os números da mão de obra no Sienge somados entre as obras (14/12/2026). `works` = obras com a seção `crew`. */
export interface PortfolioDailyCrewTotals {
  works: number;
  reports: number;
  listed: number;
  toSienge: number;
  wildcard: number;
  excluded: number;
  unlinked: number;
  unlinkedWorks: number;
  unlinkedKnown: number;
}

/** "Serviços medidos em mais de uma obra" (regra 5): o mesmo serviço (nome sem acento nem caixa) na mesma
 * unidade, com a produção por homem-dia de cada obra lado a lado. */
export interface PortfolioServices {
  /** As obras que aparecem em alguma linha, na ordem do comparativo. */
  works: PortfolioWork[];
  rows: {
    key: string;
    name: string;
    unit: string;
    /** Produção total ÷ homens-dia somando as obras. */
    perManDay: number;
    manDays: number;
    byWork: Record<string, { perManDay: number; manDays: number; quantity: number }>;
  }[];
}
/** Empresas ou funções do histograma somando as obras (01/12/2026, premissa "todo dado no Dashboard geral"):
 * TODAS, pareadas pelo nome sem acento nem caixa (`headcountKey`); a grafia exibida é a da obra com mais
 * homens-dia. Da que tem mais homens-dia para a que tem menos. */
export interface PortfolioCrewRank {
  rows: {
    key: string;
    name: string;
    /** Só nas empresas: próprio (ATR/Takt) ou empreiteiro; nas funções, sempre `false`. */
    own: boolean;
    manDays: number;
    /** Soma, entre as obras, da média de pessoas nos dias em que a empresa (ou função) esteve na obra. */
    averagePresent: number;
    /** O maior efetivo num dia numa obra só, e a obra (empate: a primeira pelo nome). */
    peak: number;
    peakWork: PortfolioWork;
    byWork: { work: PortfolioWork; manDays: number; daysPresent: number; averagePresent: number; peak: number }[];
  }[];
}
/** "Efetivo ao longo do período" (01/12/2026): a série de cada obra (`HeadcountBlock.series`, efetivo médio por
 * dia útil da semana ou do mês) empilhada, com o total de cada ponto. */
export interface PortfolioCrewSeries {
  grain: 'semana' | 'mes';
  /** As obras com algum ponto acima de zero, na ordem do comparativo. */
  works: PortfolioWork[];
  points: { key: string; label: string; total: number; byWork: Record<string, number> }[];
}
/** "Serviços medidos" (01/12/2026): TODOS os serviços medidos de todas as obras, uma linha por serviço e obra, em
 * ordem de serviço e obra. */
export interface PortfolioServiceList {
  rows: {
    key: string;
    name: string;
    unit: string;
    work: PortfolioWork;
    quantity: number;
    manDays: number;
    perManDay: number;
    best: number;
    worst: number;
    measured: number;
  }[];
}
/** Empreiteiros da produtividade somando as obras (01/12/2026): TODOS, pareados pelo nome sem acento nem caixa. */
export interface PortfolioContractors {
  rows: {
    key: string;
    name: string;
    entries: number;
    measured: number;
    manDays: number;
    /** Soma dos serviços distintos de cada obra. */
    services: number;
    byWork: { work: PortfolioWork; entries: number; measured: number; manDays: number; services: number }[];
  }[];
}
/** "Serviços a medir" (01/12/2026): TODOS os serviços com lançamento ainda sem produção medida, por obra. */
export interface PortfolioUnmeasured {
  rows: { key: string; name: string; work: PortfolioWork; entries: number; manDays: number }[];
}
/** Ocorrências do Diário de Obra por tipo, somando as obras (01/12/2026): TODOS os tipos. */
export interface PortfolioDailyEvents {
  rows: { key: string; label: string; total: number; byWork: { work: PortfolioWork; count: number }[] }[];
}
/** Mão de obra no Sienge dos diários enviados (14/12/2026): TODAS as empresas que ficaram de fora e as que foram no
 * coringa, somando as obras (pareadas pelo nome sem acento nem caixa), por pessoas·dia, com a parte de cada obra. */
export interface PortfolioDailyCrew {
  excluded: PortfolioDailyCrewRow[];
  wildcard: PortfolioDailyCrewRow[];
}
export interface PortfolioDailyCrewRow {
  key: string;
  name: string;
  personDays: number;
  byWork: { work: PortfolioWork; personDays: number }[];
}
/** Equipamentos do Diário de Obra por tipo, somando as obras (01/12/2026): TODOS, quantidade × dias e quebrados. */
export interface PortfolioDailyEquipment {
  rows: {
    key: string;
    label: string;
    quantity: number;
    outOfOrder: number;
    byWork: { work: PortfolioWork; quantity: number; outOfOrder: number }[];
  }[];
}

/** Um pilar do quadro "Prazo · Custo · Qualidade · SST" numa obra (ou em "Todas"): o número principal, até dois
 * números de apoio e o tom (bom, atenção, crítico ou neutro sem faixa), sempre com texto. */
export interface PillarCell {
  tone: Extract<Tone, 'good' | 'warn' | 'bad' | 'neutral'>;
  main: string;
  details: string[];
  /** Explicação completa ao passar o mouse. */
  title: string;
}
export type PillarKey = 'prazo' | 'custo' | 'qualidade' | 'sst';
/** Quadro "Prazo · Custo · Qualidade · SST" (01/12/2026, pedido do usuário): uma linha por obra e "Todas". Pilar
 * sem nenhum módulo mostrado fica fora de `pillars`; pilar sem dado na obra fica ausente na célula ("—"). */
export interface PortfolioPillars {
  pillars: PillarKey[];
  rows: { work: PortfolioWork; cells: Partial<Record<PillarKey, PillarCell>> }[];
  total: Partial<Record<PillarKey, PillarCell>>;
}

/** Uma etiqueta do Quadro de Restrições somando as obras (01/12/2026): os abertos e vencidos de todas e, em `byWork`,
 * de cada obra com card em aberto nela, da que tem mais vencidos para a que tem menos (empate: abertos e nome). */
export interface PortfolioRestrictionTag extends RestrictionTagCount {
  byWork: { work: PortfolioWork; open: number; overdue: number }[];
}

/** Responsáveis com mais cards vencidos no Quadro de Restrições, somando as obras (nome sem acento nem caixa). */
export interface PortfolioCardOwners {
  rows: { name: string; overdue: number; open: number; byWork: { work: PortfolioWork; overdue: number; open: number }[] }[];
}

export interface PortfolioHeat {
  buckets: { key: string; label: string; short: string; analyzed: boolean }[];
  rows: { work: PortfolioWork; cells: (BucketPpc | undefined)[] }[];
  /** Todas as obras somadas, coluna a coluna. */
  total: BucketPpc[];
}
export interface PortfolioPareto {
  failures: number;
  rows: {
    cause: string;
    total: number;
    share: number;
    accumulated: number;
    /** Entre as causas que somam 80% dos não cumpridos. */
    vital: boolean;
    top: { work: PortfolioWork; total: number; share: number };
  }[];
}
export interface PortfolioCompanies {
  /** As obras que aparecem em alguma linha, na ordem das linhas do comparativo. */
  works: PortfolioWork[];
  /** Empresas com linhas em duas ou mais obras no período, da que tem mais linhas para a que tem menos. */
  rows: {
    name: string;
    total: { planned: number; fulfilled: number; percent?: number };
    byWork: Record<string, { planned: number; fulfilled: number; percent?: number }>;
  }[];
}
export interface PortfolioResponsibles {
  /** Até 6 responsáveis terceiros com mais pendências em aberto no sábado final, somando as obras. */
  rows: { label: string; total: number; none?: boolean; byWork: { work: PortfolioWork; count: number }[] }[];
}

export interface PortfolioSafetyTypes {
  /** Até 6 tipos com mais apontamentos feitos no período, somando as obras (a lista de tipos é a mesma em todas). */
  rows: { key: string; label: string; total: number; byWork: { work: PortfolioWork; count: number }[] }[];
  /** Quantos tipos tiveram apontamento no período, contando os que não couberam em `rows` (a pizza "Por tipo"
   * junta o resto em "Outros"). */
  kinds: number;
}

export interface PortfolioData {
  period: DashboardPeriod;
  /** As obras escolhidas que já tinham começado até o fim do período, na ordem padrão (nome). */
  rows: PortfolioRow[];
  /** Obras escolhidas que só começam depois do período (citadas na linha de escopo). */
  notStarted: PortfolioWork[];
  totals: PortfolioTotals;
  /** Até 9 cartões (regra 13; o 7º, de segurança, desde 06/11/2026; efetivo e cards vencidos desde 12/11/2026), já respeitando quadros escondidos e módulos sem acesso. */
  kpis: KpiCard[];
  sentence: Segment[];
  heat: PortfolioHeat;
  pareto: PortfolioPareto;
  companies: PortfolioCompanies;
  responsibles: PortfolioResponsibles;
  safetyTypes: PortfolioSafetyTypes;
  services: PortfolioServices;
  cardOwners: PortfolioCardOwners;
  /** Desde 01/12/2026 (premissa do usuário: todo dado no Dashboard geral): histograma, produtividade e Diário de
   * Obra com tudo o que os blocos trazem, somando as obras. */
  /** Quadro "Prazo · Custo · Qualidade · SST" logo depois dos cartões (01/12/2026). */
  pillars: PortfolioPillars;
  crewSeries: PortfolioCrewSeries;
  crewCompanies: PortfolioCrewRank;
  crewRoles: PortfolioCrewRank;
  serviceList: PortfolioServiceList;
  contractors: PortfolioContractors;
  unmeasured: PortfolioUnmeasured;
  dailyEvents: PortfolioDailyEvents;
  dailyEquipment: PortfolioDailyEquipment;
  /** Mão de obra no Sienge (14/12/2026): as empresas de fora e as do coringa, somando as obras. */
  dailyCrew: PortfolioDailyCrew;
  /** Lista de presença (3.2), desde 03/12/2026: as contas somando as obras e TODAS as linhas de cada obra. */
  presence: PortfolioPresence;
  /** Controle de custos (2.1), desde 19/12/2026: as somas das obras com foto e as com medição velha ou estouro. */
  costControl: CostControlPortfolio;
  /** Por módulo, as obras do período sem dado dele ("Sem plano de longo prazo: …"). */
  noData: Record<PortfolioModule, PortfolioWork[]>;
}

export interface PortfolioInput {
  selection?: PeriodSelection;
  /** Obras escolhidas; ausente = todas as liberadas. */
  workIds?: ReadonlySet<string>;
  /** Quadros escolhidos; ausente = todos os que a pessoa pode abrir. */
  modules?: ReadonlySet<PortfolioModule>;
  /** Empreiteiros escolhidos (05/11/2026, pedido do usuário depois do modelo): nomes comparados sem acento nem
   * caixa (`companyKey`), como na aba 0. Ausente = sem recorte. */
  companies?: ReadonlySet<string>;
}
export interface PortfolioReady {
  data: PortfolioData;
  actorName: string;
  today: LocalDate;
  /** O que o seletor de período precisa (semana atual, primeira semana com dado, âncora). */
  periodContext: PeriodContext;
  /** Todas as obras liberadas para a pessoa, para o seletor "Obras". */
  works: PortfolioWork[];
  /** Quais módulos a pessoa pode abrir. */
  access: Record<PortfolioModule, boolean>;
  /** Empreiteiros do seletor, somando as obras escolhidas (curto prazo, terminalidade e equipes), grafias
   * equivalentes numa opção só. */
  companyOptions: { value: string; count: number }[];
  /** Com recorte de empreiteiro: as obras escolhidas onde nenhum dos empreiteiros aparece (saem das linhas). */
  withoutCompany: PortfolioWork[];
  /** Módulos cuja leitura (rotas do Dashboard geral) ainda não chegou ou falhou. */
  loading: PortfolioModule[];
  unavailable: { module: PortfolioModule; message: string }[];
}
export type PortfolioState =
  { status: 'loading' } | { status: 'error'; message: string; retry: () => void } | ({ status: 'ready' } & PortfolioReady);

/** Resposta de `GET /api/dashboard/obras`: o que não vem no planejamento já carregado, para todas as obras
 * liberadas de uma vez (regra 15). Longo prazo só para quem pode abrir o módulo; terminalidade sem fotos. */
/** Um apontamento de segurança como a rota do geral o entrega: o que o cálculo precisa, sem descrição nem fotos,
 * para a resposta de todas as obras (milhares de apontamentos) ficar leve. */
export type PortfolioSafetyItem = Pick<SafetyItem, 'typeId' | 'consequence' | 'observedOn' | 'status' | 'correctedOn'>;

export interface PortfolioSourcesResponse {
  /** A pessoa pode abrir o longo prazo (senão `longTerm` não vem em nenhuma obra). */
  longTermAccess: boolean;
  /** Migração da terminalidade aplicada. */
  terminalityAvailable: boolean;
  /** Migração 0040 (segurança do trabalho) aplicada. Ausente em resposta antiga = indisponível. */
  safetyAvailable?: boolean;
  /** A lista única de tipos de apontamento (todos, ativos e desativados); vem uma vez para todas as obras. */
  safetyTypes?: SafetyType[];
  works: {
    workId: string;
    /** Documento do plano de longo prazo; `null` = a obra não tem plano salvo; ausente = sem acesso ou erro. */
    longTerm?: LongTermPlanDocument | null;
    longTermError?: string;
    /** Pendências da obra sem fotos (`photos` vazio); ausente = indisponível ou erro. */
    terminality?: TerminalityData;
    terminalityError?: string;
    /** Apontamentos de segurança da obra, só com as colunas que o geral usa (sem descrição nem fotos); ausente =
     * indisponível ou erro. */
    safety?: PortfolioSafetyItem[];
    safetyError?: string;
    /** Empreiteiros ligados ao Hub (10/12/2026): a conta da obra; ausente = indisponível ou erro. */
    hubLinks?: HubLinkCount;
    hubLinksError?: string;
  }[];
  /** Migração 0074 (`work_contractors`) aplicada. Ausente em resposta antiga = indisponível. */
  hubLinksAvailable?: boolean;
}
