import type { WorkCalendar, TaskDuration } from './plan-schedule';
export type Id = string;
/** ISO calendar date (YYYY-MM-DD), without timezone conversion. */
export type LocalDate = string;
export interface RecordBase {
  id: Id;
  createdAt: string;
  updatedAt: string;
}
export interface Work extends RecordBase {
  name: string;
  code: string;
  description: string;
  active: boolean;
  previsionProjectId?: string;
}
export interface Location extends RecordBase {
  workId: Id;
  name: string;
  code: string;
  parentId?: Id;
}
export interface ProductionSequence extends RecordBase {
  workId: Id;
  name: string;
  defaultTaktDays: number;
  calendar: 'calendar_days' | 'business_days';
  startDate?: string;
}
/** A wagon is a temporal production cycle. Locations belong only to activities. */
export interface Wagon extends RecordBase {
  sequenceId: Id;
  number: number;
  predecessorId?: Id;
  plannedStart: LocalDate;
  plannedEnd: LocalDate;
  taktDays: number;
  actualStart?: LocalDate;
  responsibleIds: Id[];
}
export type ActivityStatus = 'not_started' | 'in_progress' | 'completed';
export interface Activity extends RecordBase {
  wagonId: Id;
  name: string;
  locationId: Id;
  responsibleId: Id;
  plannedStart: LocalDate;
  plannedEnd: LocalDate;
  progress: number;
  status: ActivityStatus;
  weight: number;
  mandatory: boolean;
  origin: 'manual' | 'mock' | 'prevision' | 'long_term';
  previsionExternalId?: string;
  teamId?: Id;
  notes?: string;
}
/** Dependência término-início entre atividades. O produto reprograma manualmente, por decisão
 * de escopo: a dependência serve para ler a rede e apontar incoerência, nunca para mover datas. */
export interface ActivityDependency extends RecordBase {
  predecessorId: Id;
  successorId: Id;
}

/** Plano mensal de médio prazo: a folha que o planejador preenche para o mês, que nasce vazia.
 * Até 16/11/2026 era um plano por mês por obra; desde então o mesmo mês pode ter mais de um (o nome
 * repetido ganha " (2)" e, onde só um aparece, vale o criado por último — `newestPlanFirst`). A linha de base é o próprio plano congelado — `baselineOf` aponta
 * para o plano de origem e `frozenAt` marca o congelamento; plano congelado não aceita edição,
 * e por isso pode ser aberto no mesmo cronograma para comparar com o vivo. `copiedFromPlanId` aponta
 * o plano do mês anterior de que este nasceu como cópia (o horizonte de cada plano é de três meses). */
export interface MediumTermPlan extends RecordBase {
  version?: number;
  calendar?: WorkCalendar;
  workId: Id;
  month: string;
  name: string;
  baselineOf?: Id;
  frozenAt?: string;
  createdBy: Id;
  copiedFromPlanId?: Id;
  /** 04/11/2026: `legalizacao` é o Gantt de legalização da aba 1 (os 12 meses até a entrega), que
   * usa o mesmo cronograma do médio prazo mas fica fora de tudo que é do plano do mês. Sem tipo, é
   * o plano mensal. Os dois campos vivem no `schedule_meta`, sem migração; `month` guarda o mês em
   * que a janela começa. */
  kind?: 'legalizacao';
  /** Entrega contratual (só no Gantt de legalização): o prazo final do marco "Entrega das chaves". */
  deliveryDate?: LocalDate;
}
/** Linha do plano mensal. Escrita à mão; `activityId` liga ao longo prazo quando faz sentido,
 * sem obrigar — é o rastro entre o mês detalhado e o serviço macro. */
/** Os oito tipos de restrição do Project, com as siglas do pt-BR (OMBP, OMTP, NIAD, NIDD, NTAD,
 * NTDD, DIE, DTE). ASAP e ALAP não levam data; os demais exigem `constraintDate`. */
export type ConstraintType = 'ASAP' | 'ALAP' | 'SNET' | 'SNLT' | 'FNET' | 'FNLT' | 'MSO' | 'MFO';
export const CONSTRAINT_TYPES: ConstraintType[] = ['ASAP', 'ALAP', 'SNET', 'SNLT', 'FNET', 'FNLT', 'MSO', 'MFO'];
/** Tarefa do plano do mês. `level` é o recuo, como no MS Project: o pai de uma linha é a linha
 * anterior mais próxima com nível menor. Linha com filhos é resumo — início, término e avanço
 * dela são os dos filhos, calculados na leitura (`rollUp`), e não os valores guardados aqui.
 * `constraintType`/`constraintDate` são a restrição do Project (sem tipo = "O mais breve
 * possível"); `anchorStart` é o formato antigo da restrição "Não iniciar antes de", que o motor
 * ainda lê (`constraintOf`) e que deixa de ser gravado. `deadline` é o "Prazo final": não
 * reprograma, só reduz a folga e acende o indicador quando o término passa dele.
 * `actualStart`/`actualEnd` são o início e o término reais, que prendem as datas como no
 * Project. `duration` de valor zero é marco. */
export interface PlanTask extends RecordBase {
  version?: number;
  duration?: TaskDuration;
  /** @deprecated Restrição NIAD gravada antes de 13/10/2026; use `constraintType`/`constraintDate`. */
  anchorStart?: string;
  constraintType?: ConstraintType;
  constraintDate?: string;
  deadline?: string;
  sourceTaskId?: Id;
  planId: Id;
  name: string;
  plannedStart: LocalDate;
  plannedEnd: LocalDate;
  actualStart?: LocalDate;
  actualEnd?: LocalDate;
  teamId?: Id;
  /** Recursos além do primeiro (17/11/2026: "precisamos ter a opção de colocar mais de um recurso").
   * `teamId` continua sendo o primeiro, na coluna de sempre; os demais vão no `schedule_meta`, sem
   * migração. Leia sempre por `taskTeamIds`. */
  extraTeamIds?: Id[];
  /** Local da tarefa (11/12/2026, proposta do Daniel: "o médio prazo é o único planejamento que ainda não tem
   * vínculo com local"): um dos "Locais da obra" (`lob_locals`), a mesma lista da Linha de Balanço e do curto
   * prazo. Vive no `schedule_meta`, sem migração. Resumo também recebe local, e a subtarefa sem local próprio
   * herda o do resumo mais próximo acima dela (`taskLocals`). */
  localId?: Id;
  activityId?: Id;
  notes?: string;
  /** "Adicionar à Linha do Tempo" do Project: a tarefa aparece na faixa da linha do tempo acima do Gantt. */
  timeline?: boolean;
  /** Serviço da Linha de Balanço de que a linha veio ("Trazer da Linha de Balanço", Gantt de
   * legalização): trazer de novo atualiza início, duração e % desta linha. Indicador LB na tabela. */
  lobServiceId?: Id;
  progress: number;
  order: number;
  level: number;
}
/** Dependência término-início entre linhas do plano mensal. */
/** Vínculo entre linhas do plano, nos quatro tipos do Project. `lagDays` é a defasagem: positiva
 * é espera, negativa é antecipação. `lagBusiness` diz se ela conta em dias úteis (o `2d` digitado)
 * ou corridos (`2dd`) — a distinção existe no Project e muda a data quando cai em fim de semana. */
export type LinkType = 'TI' | 'II' | 'TT' | 'IT';
export const LINK_TYPES: LinkType[] = ['TI', 'II', 'TT', 'IT'];
export interface PlanDependency extends RecordBase {
  predecessorId: Id;
  successorId: Id;
  type: LinkType;
  lagDays: number;
  lagBusiness: boolean;
}
/** Equipe executora, o cadastro que o cronograma usa como recurso e a planilha semanal usa
 * nas colunas Empresa e Equipe. Capacidade em atividades simultâneas por semana. */
export interface Team extends RecordBase {
  workId: Id;
  company: string;
  name: string;
  weeklyCapacity: number;
}
/** Lançamento datado de percentual executado. `Activity.progress` guarda só o valor atual;
 * a série histórica vive aqui, para comparar planejado e realizado ao longo do tempo. */
export interface ProgressEntry extends RecordBase {
  activityId: Id;
  recordedDate: LocalDate;
  progress: number;
  recordedBy: Id;
}
export interface TerminalityCriterion extends RecordBase {
  activityId: Id;
  description: string;
  mandatory: boolean;
  fulfilled: boolean;
  confirmedAt?: string;
  confirmedBy?: Id;
}
export interface PendingItem extends RecordBase {
  wagonId: Id;
  activityId?: Id;
  description: string;
  responsibleId: Id;
  dueDate: LocalDate;
  status: 'open' | 'resolved';
  blocksTerminality: boolean;
  resolvedAt?: string;
  resolution?: string;
}
export type BoardStatus = 'identificada' | 'em_tratativa' | 'resolvida';
/** `leadTimeDays` é o prazo de obtenção da pendência. Quando informado junto da atividade,
 * o limite de resolução deixa de ser digitado e passa a sair do início previsto dela. */
export interface Restriction extends RecordBase {
  wagonId: Id;
  activityId?: Id;
  description: string;
  responsibleId: Id;
  dueDate: LocalDate;
  status: 'open' | 'resolved';
  blocksExecution: boolean;
  blocksTerminality: boolean;
  resolvedAt?: string;
  resolution?: string;
  boardStatus: BoardStatus;
  leadTimeDays?: number;
}
export interface Release extends RecordBase {
  wagonId: Id;
  predecessorId?: Id;
  type: 'initial' | 'normal' | 'exceptional';
  justification?: string;
  authorizedBy: Id;
  regularizationResponsibleId?: Id;
  dueDate?: LocalDate;
  releasedAt: string;
  acceptedPendingIds: Id[];
  acknowledgedDebtIds: Id[];
}
export interface TerminalityDebt extends RecordBase {
  pendingItemId: Id;
  releaseId: Id;
  responsibleId: Id;
  dueDate: LocalDate;
}
/** Causas de não cumprimento usadas na análise do PPC. Lista fechada, como na planilha que
 * este módulo substitui — "Falha de Equipamento" (quebrou) e "Falta de equipamento" (não
 * havia) são causas diferentes de propósito. */
export const NON_FULFILLMENT_CAUSES = [
  'Atraso de tarefas antecedentes',
  'Baixa Produtividade',
  'Falha de comunicação',
  'Falha de definição de projeto',
  'Falha de Equipamento',
  'Falha de Gestão do Empreiteiro',
  'Falha de Planejamento',
  'Falta de equipamento',
  'Falta de Mão de Obra',
  'Falta de Material',
  'Intempéries',
  'Mudança de prioridade',
  'Problemas não previstos na execução',
  'Retrabalho',
  'Superestimação da produtividade',
  'Demanda extra',
  'Falta de documentação',
  // 08/10/2026, na importação do histórico da Blentt: causas que a planilha da obra usava e a lista
  // não tinha. "Causa não informada" registra o "Não" que ficou sem causa na planilha, em vez de
  // inventar uma; não deve ser a escolha de quem preenche a semana agora.
  'Mudança de Planejamento',
  'Mudança do método executivo',
  // 28/10/2026, na importação do histórico da Atmos: a falha é da construtora, não do empreiteiro.
  'Falha de Gestão da Construtora',
  'Causa não informada',
] as const;
export type NonFulfillmentCause = (typeof NON_FULFILLMENT_CAUSES)[number];
/** Compromisso semanal do Last Planner, na forma da planilha de produção: empresa e equipe (do
 * cadastro), período dentro da semana e os dias marcados. A semana é montada do zero: `name` é
 * escrito à mão, porque a planilha real mistura frentes de obra com tarefas de engenharia
 * ("Diário de obra", "GFIP", "Visita"), que não existem no cronograma. `activityId` liga a uma
 * atividade quando faz sentido, sem obrigar. `weekStart` é sempre a segunda-feira, para o PPC
 * agrupar por semanas canônicas, e `fulfilled` indefinido = ainda não apurado.
 * `weekdays` usa 1 (segunda) a 6 (sábado). */
/** Linha da planilha da semana. Ela se sustenta sozinha: o fornecedor é texto escrito na própria
 * linha e a equipe é opcional, porque na obra a semana é preenchida direto, sem depender de
 * cadastro feito em outra tela. O calendário de segunda a sábado não é guardado — ele se preenche
 * a partir de `startDate` e `endDate`, que é o que o engenheiro digita. */
export interface WeeklyCommitment extends RecordBase {
  workId: Id;
  name: string;
  supplier: string;
  activityId?: Id;
  weekStart: LocalDate;
  weekEnd: LocalDate;
  responsibleId: Id;
  teamId?: Id;
  startDate: LocalDate;
  endDate: LocalDate;
  fulfilled?: boolean;
  cause?: NonFulfillmentCause;
  justification?: string;
  recordedAt?: string;
  recordedBy?: Id;
  /** Posição na planilha da semana, gravada quando alguém insere uma linha no meio ou arrasta uma linha
   * (30/10/2026). Sem ela, a linha segue a ordem de inclusão (`sheetOrder`). */
  order?: number;
  /** Local da linha (05/11/2026, opcional): o id de um dos "Locais da obra" da Linha de Balanço do longo prazo
   * (`lob_locals`), para filtrar as tarefas por local no PDF. Sem ele, a linha não tem local. */
  localId?: Id;
  /** NC da FVS que esta linha programa (09/12/2026, opcional): o id da não conformidade na FVS, gravado quando o
   * planejador leva a NC para a semana pelo painel "NCs da FVS". Com ele a tela diz "na semana N" no painel, não
   * repete a NC na mesma semana e mostra a situação lida da FVS na linha. Quem encerra a NC é só a FVS. */
  fvsNcId?: string;
}
/** Cópia imutável das datas planejadas de uma obra num momento. Reprogramar o
 * planejamento atual nunca altera uma linha de base já salva. */
export interface BaselineWagon {
  id: Id;
  number: number;
  plannedStart: LocalDate;
  plannedEnd: LocalDate;
}
export interface BaselineActivity {
  id: Id;
  wagonId: Id;
  name: string;
  locationId: Id;
  plannedStart: LocalDate;
  plannedEnd: LocalDate;
  weight: number;
}
export interface Baseline extends RecordBase {
  workId: Id;
  name: string;
  createdBy: Id;
  wagons: BaselineWagon[];
  activities: BaselineActivity[];
}
/** Modelo IFC da obra. O arquivo vive no Storage; cada envio cria uma versão nova e
 * as anteriores nunca são apagadas. */
export interface IfcModel extends RecordBase {
  workId: Id;
  name: string;
  discipline: string;
}
/** `storagePath` é opcional de propósito: o IFC é uma base de dados, e o que o planejamento
 * consome são as tabelas transcritas dele. Guardar o arquivo é o que permite abrir o modelo em
 * 3D, mas esbarra no limite por arquivo do Storage — sem ele a versão continua válida, só não
 * abre no visualizador. */
export interface IfcModelVersion extends RecordBase {
  modelId: Id;
  version: number;
  fileName: string;
  fileSize: number;
  storagePath?: string;
  uploadedBy: Id;
  storeys: string[];
  elementCount: number;
}
/** Regra de vínculo entre elementos IFC e um serviço (nome de atividade). As regras são
 * persistidas; o vínculo elemento a elemento é resolvido na visualização, nunca gravado —
 * seriam dezenas de milhares de linhas num snapshot que trafega inteiro a cada comando. */
export type LinkRuleProperty = 'pavimento' | 'tipo';
export interface LinkRuleCriterion {
  property: LinkRuleProperty;
  operator: 'igual' | 'contem';
  value: string;
}
export interface LinkRule extends RecordBase {
  workId: Id;
  order: number;
  serviceName: string;
  criteria: LinkRuleCriterion[];
}
export interface User extends RecordBase {
  name: string;
  role: 'viewer' | 'planner' | 'manager' | 'admin';
  workIds: Id[];
  /** Módulos em desenvolvimento liberados pelo admin para a pessoa (seções da obra, como
   * "medio-prazo"), sem torná-la admin nem desenvolvedora. Os abertos a todos não entram aqui. */
  modules?: string[];
  /** Classes de usuário da pessoa (migração 0083, `profiles.class_ids`, 20/12/2026): o que ela acessa é a soma delas,
   * já gravada em `modules` pelo servidor, mais os avisos marcados nela. Gravado só pela rota `/api/admin/classes`,
   * fora do `commit_planning`. Ausente = sem classe (com o "acesso anterior" em `modules`, ou sem nada). */
  classIds?: string[];
  /** Técnico de segurança do trabalho (migração 0040, `profiles.tst`): tipo que se soma ao papel. Só quem
   * é TST lança e finaliza apontamentos na aba 6 (Segurança do trabalho). Ausente = não é TST. */
  tst?: boolean;
  /** Recebe o resumo semanal por e-mail aos sábados (migração 0050, `profiles.weekly_summary`). Só vale para
   * admin; gravado pela rota `/api/dashboard/resumo-semanal`, fora do `commit_planning`. Ausente = não recebe. */
  weeklySummary?: boolean;
}
export interface HistoryEvent {
  id: Id;
  entityId: Id;
  entityType: string;
  action: string;
  authorId: Id;
  occurredAt: string;
  changes: Record<string, unknown>;
}
export interface PlanningData {
  works: Work[];
  locations: Location[];
  sequences: ProductionSequence[];
  wagons: Wagon[];
  activities: Activity[];
  criteria: TerminalityCriterion[];
  pendingItems: PendingItem[];
  restrictions: Restriction[];
  releases: Release[];
  debts: TerminalityDebt[];
  teams: Team[];
  progressEntries: ProgressEntry[];
  commitments: WeeklyCommitment[];
  baselines: Baseline[];
  dependencies: ActivityDependency[];
  plans: MediumTermPlan[];
  planTasks: PlanTask[];
  planDependencies: PlanDependency[];
  ifcModels: IfcModel[];
  ifcVersions: IfcModelVersion[];
  linkRules: LinkRule[];
  users: User[];
  history: HistoryEvent[];
}
export type WagonStatus = 'not_started' | 'in_production' | 'restricted' | 'terminal';

/** Os recursos (equipes) de uma tarefa do plano, na ordem escolhida e sem repetição: o primeiro
 * (`teamId`) e os adicionais (`extraTeamIds`). Como no Project, cada recurso fica ocupado pela tarefa
 * inteira. */
export function taskTeamIds(task: Pick<PlanTask, 'teamId' | 'extraTeamIds'>): Id[] {
  return [...new Set([task.teamId, ...(task.extraTeamIds ?? [])].filter((id): id is Id => !!id))];
}
/** Grava a lista de recursos na tarefa: o primeiro em `teamId`, os demais em `extraTeamIds`. */
export function setTaskTeamIds<T extends Pick<PlanTask, 'teamId' | 'extraTeamIds'>>(task: T, ids: readonly Id[]): T {
  const unique = [...new Set(ids.filter(Boolean))];
  task.teamId = unique[0];
  if (unique.length > 1) task.extraTeamIds = unique.slice(1);
  else delete task.extraTeamIds;
  return task;
}
