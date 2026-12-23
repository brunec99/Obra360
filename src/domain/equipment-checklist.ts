/** Aba 9, Checklist de equipamentos (11/11/2026): a inspeção diária, semanal e mensal dos equipamentos da
 * obra. Três peças: o MODELO (a ficha: tipo de equipamento, periodicidade e os itens a conferir), lista
 * única para todas as obras, que o TST edita; o EQUIPAMENTO da obra ("Betoneira 01"), de um tipo; e a
 * INSPEÇÃO, o preenchimento de um modelo num equipamento num dia, com a resposta de cada item. A inspeção
 * guarda o texto dos itens como estava no dia: editar o modelo não reescreve o histórico. Puro, sem banco. */

/** 'once' é a LIBERAÇÃO do equipamento (17/11/2026, migração 0053), sem período. Desde 01/12/2026 (pedido da
 * equipe de SST: "liberações não devem conter prazo ou cobrança de preenchimento; será preenchido quando houver
 * alguma situação") ela não fica pendente nem entra na conta dos devidos, e pode ser registrada de novo a cada
 * situação (o equipamento voltou da manutenção, foi remontado). */
export type ChecklistFrequency = 'daily' | 'weekly' | 'monthly' | 'once';
export const CHECKLIST_FREQUENCIES: readonly ChecklistFrequency[] = ['daily', 'weekly', 'monthly', 'once'];
export const FREQUENCY_LABEL: Record<ChecklistFrequency, string> = {
  daily: 'Diário',
  weekly: 'Semanal',
  monthly: 'Mensal',
  once: 'Liberação',
};
/** O nome por extenso, para a lista de escolha do modelo. */
export const FREQUENCY_OPTION_LABEL: Record<ChecklistFrequency, string> = {
  ...FREQUENCY_LABEL,
  monthly: 'Mensal (vence 30 dias depois da última)',
  once: 'Liberação (sem prazo: quando houver)',
};
/** O checklist mensal vale por 30 dias a partir da última inspeção (01/12/2026, pedido da equipe de SST: "considerar
 * vencido quando a data da última inspeção realizada for superior a 30 dias"). Feito em 01/11, vale até 01/12 e
 * vence em 02/12. Até então o mensal seguia o mês do calendário. */
export const MONTHLY_VALID_DAYS = 30;
/** "já foi preenchido hoje", "... nesta semana", "... nos últimos 30 dias", "já foi preenchido" (a liberação). */
export const FREQUENCY_DONE: Record<ChecklistFrequency, string> = {
  daily: 'hoje',
  weekly: 'nesta semana',
  monthly: 'nos últimos 30 dias',
  once: '',
};
/** Quanto vale a marca "não se aplica": "Não se aplica hoje", "... nesta semana", "... por 30 dias". */
export const SKIP_PERIOD: Record<ChecklistFrequency, string> = { daily: 'hoje', weekly: 'nesta semana', monthly: 'por 30 dias', once: '' };

/** Conforme, não conforme e não se aplica. */
export type ChecklistAnswer = 'c' | 'nc' | 'na';
export const CHECKLIST_ANSWERS: readonly ChecklistAnswer[] = ['c', 'nc', 'na'];
export const ANSWER_LABEL: Record<ChecklistAnswer, string> = { c: 'Conforme', nc: 'Não conforme', na: 'Não se aplica' };

export interface ChecklistModelItem {
  id: string;
  text: string;
}
export interface ChecklistModel {
  id: string;
  /** Nome da ficha: "Betoneira — diário". */
  name: string;
  /** Tipo de equipamento a que se aplica: "Betoneira". Liga o modelo aos equipamentos das obras. */
  equipmentType: string;
  frequency: ChecklistFrequency;
  items: ChecklistModelItem[];
  /** Quem preenche informa o nº do equipamento ou o pavimento (17/11/2026, migração 0053): o mesmo checklist
   * vale para vários lugares ("Rede U, piso a piso") e pode ser preenchido mais de uma vez no período, uma
   * por local. */
  asksLocation: boolean;
  active: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}
export interface ChecklistEquipment {
  id: string;
  workId: string;
  /** Identificação na obra: "Betoneira 01", "Serra circular — carpintaria". */
  name: string;
  equipmentType: string;
  active: boolean;
  /** O segredo do link do operador (`/checklist/<token>`), desde 12/11/2026. Só TST e admin o recebem; vazio
   * antes da migração 0048. */
  publicToken: string;
  /** Os checklists do QR, desde 16/11/2026 (migração 0052): o equipamento recebe sozinho os modelos ativos do
   * tipo dele; `extraModelIds` são modelos de outro tipo que o admin incluiu, e `hiddenModelIds` são modelos do
   * tipo que o admin tirou. Vazios = só o tipo, como antes. */
  extraModelIds: string[];
  hiddenModelIds: string[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}
/** Foto da inspeção no bucket `checklist`. `url` é a URL assinada, preenchida só quando a tela pede. */
export interface ChecklistPhoto {
  id: string;
  path: string;
  url?: string;
}
export type ChecklistRunSource = 'app' | 'link';
/** A tratativa do TST para um item não conforme (23/11/2026, pedido da equipe de SST): o que foi feito ou
 * combinado ("manutenção agendada", "cobrado da empresa o manual, prazo dia 30"). Com ela, a não conformidade
 * fica validada: o equipamento segue liberado com a justificativa. Vai dentro da resposta, no JSON da inspeção. */
export interface ChecklistTreatment {
  text: string;
  /** Quem escreveu (id e nome no dia) e quando. */
  by: string;
  byName: string;
  at: string;
}
export interface ChecklistRunAnswer {
  itemId: string;
  /** O texto do item no dia da inspeção. */
  text: string;
  answer: ChecklistAnswer;
  note: string;
  /** Só em item não conforme, depois que o TST trata. */
  treatment?: ChecklistTreatment;
}
export interface ChecklistRun {
  id: string;
  workId: string;
  equipmentId: string;
  modelId: string;
  /** Nome e periodicidade do modelo no dia da inspeção. */
  modelName: string;
  frequency: ChecklistFrequency;
  doneOn: string;
  /** O nº do equipamento ou o pavimento a que a inspeção se refere; vazio quando o modelo não pede. */
  location: string;
  /** Sem nenhuma resposta, o registro não é uma inspeção: é a marca "não se aplica" do período (`isSkippedRun`),
   * com o motivo em `note`. */
  answers: ChecklistRunAnswer[];
  note: string;
  /** Quem operou e respondeu (nome digitado). Obrigatório pelo link do operador; opcional na tela logada. */
  operatorName: string;
  /** A empresa em que o operador trabalha (20/11/2026, migração 0054). Obrigatória pelo link; opcional na tela. */
  operatorCompany: string;
  /** Assinatura desenhada: o PNG no bucket e a hora em que foi colhida. */
  signaturePath: string | null;
  signedAt: string | null;
  photos: ChecklistPhoto[];
  /** 'link': preenchida pelo operador, sem login, pelo QR do equipamento (`createdBy` = 'qr'). */
  source: ChecklistRunSource;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

/** O que a aba carrega: os modelos (todos, a lista é única), os equipamentos da obra e as inspeções dela
 * desde `CHECKLIST_WINDOW_DAYS` atrás. */
export interface ChecklistData {
  models: ChecklistModel[];
  equipment: ChecklistEquipment[];
  runs: ChecklistRun[];
}
/** `canEdit`: registra e corrige inspeções (TST e admin). `canManage`: cadastra modelos e equipamentos e
 * troca o link do QR (só admin, desde 12/11/2026). */
export type ChecklistResponse =
  | { available: false }
  | ({ available: true; canEdit: boolean; canManage: boolean; today: string; work?: { code: string; name: string } } & ChecklistData);

/** Foto na gravação: só `id` mantém uma foto que a inspeção já tem; com `data` (JPEG em base64) é nova. */
export interface ChecklistPhotoInput {
  id: string;
  data?: string;
}

export type ChecklistCommand =
  | {
      type: 'save_model';
      id?: string;
      name: string;
      equipmentType: string;
      frequency: ChecklistFrequency;
      /** Pedir o nº do equipamento ou o pavimento a quem preenche. Ausente mantém o que o modelo tem. */
      asksLocation?: boolean;
      /** Item com `id` é um item existente (mantém o id); sem, é novo. A ordem é a da lista. */
      items: { id?: string; text: string }[];
    }
  | { type: 'set_model_active'; id: string; active: boolean }
  | { type: 'save_equipment'; id?: string; workId: string; name: string; equipmentType: string }
  | { type: 'set_equipment_active'; id: string; active: boolean }
  /** Os checklists que o QR do equipamento mostra: a lista final dos modelos ativos ligados a ele. */
  | { type: 'set_equipment_models'; id: string; modelIds: string[] }
  /** Troca o segredo do link: a etiqueta antiga deixa de valer. */
  | { type: 'rotate_equipment_token'; id: string }
  | {
      type: 'save_run';
      id?: string;
      workId: string;
      equipmentId: string;
      modelId: string;
      doneOn: string;
      /** Nº do equipamento ou pavimento. Ausente mantém o que a inspeção já tem. */
      location?: string;
      answers: { itemId: string; answer: ChecklistAnswer; note?: string }[];
      note?: string;
      operatorName?: string;
      /** Empresa do operador. Ausente mantém a que a inspeção já tem. */
      operatorCompany?: string;
      /** PNG em base64 de uma assinatura nova. Ausente mantém a que a inspeção já tem. */
      signature?: string;
      /** A lista final de fotos, na ordem. Ausente mantém as que a inspeção já tem. */
      photos?: ChecklistPhotoInput[];
    }
  | { type: 'delete_run'; id: string }
  /** "Não se aplica" no período corrente (23/11/2026): o equipamento não foi usado (sem serviço em balancim no
   * dia), e o checklist deixa de contar como pendente. Desfaz-se excluindo a marca (`delete_run`). */
  | { type: 'skip_run'; workId: string; equipmentId: string; modelId: string; note?: string }
  /** "Dar baixa" em vários de uma vez (01/12/2026, pedido da equipe de SST: "opção de baixar o que não se aplica no
   * dia"): a mesma marca de `skip_run` para cada checklist escolhido, com um motivo só. Tudo ou nada. */
  | { type: 'skip_runs'; workId: string; items: { equipmentId: string; modelId: string }[]; note?: string }
  /** A tratativa do TST nos itens não conformes de uma inspeção. Texto vazio tira a tratativa do item. */
  | { type: 'treat_run'; id: string; treatments: { itemId: string; text: string }[] };

export const CHECKLIST_TST_ONLY_MESSAGE =
  'Só técnicos de segurança (TST) e administradores registram e corrigem inspeções pela tela; o operador usa o QR do equipamento.';
export const CHECKLIST_ADMIN_ONLY_MESSAGE = 'Só administradores cadastram modelos e equipamentos e trocam o link do QR.';
export const CHECKLIST_LIMITS = {
  name: 80,
  item: 200,
  items: 60,
  note: 300,
  treatment: 300,
  location: 60,
  operator: 80,
  company: 80,
  photos: 4,
  /** Checklists por "dar baixa" em lote. */
  skipBatch: 200,
  /** Tamanho em base64 (caracteres): ~900 KB de JPEG por foto e ~220 KB de PNG na assinatura. */
  photoData: 1_200_000,
  signatureData: 300_000,
} as const;

export const CHECKLIST_BUCKET = 'checklist';
/** Caminhos no bucket `checklist`. A assinatura leva um id próprio: assinar de novo não reaproveita o arquivo. */
export const checklistPhotoPath = (workId: string, runId: string, photoId: string) => `${workId}/${runId}/${photoId}.jpg`;
export const checklistSignaturePath = (workId: string, runId: string, id: string) => `${workId}/${runId}/assinatura-${id}.png`;
/** O arquivo é o que diz ser? Confere a assinatura do formato no começo do base64 (JPEG `FF D8 FF`, PNG). */
export const isJpegBase64 = (data: string) => /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(data);
export const isPngBase64 = (data: string) => /^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(data);

/** O segredo do link do operador: 32 a 64 caracteres de URL. */
export const CHECKLIST_TOKEN = /^[A-Za-z0-9_-]{32,64}$/;
export const checklistPublicPath = (token: string) => `/checklist/${token}`;

/** O que o operador vê ao abrir o link do QR: o equipamento, os checklists dele e a situação de cada um no
 * período corrente. Nada além disso sai do sistema por este caminho. */
export interface OperatorChecklistDue {
  modelId: string;
  name: string;
  frequency: ChecklistFrequency;
  items: ChecklistModelItem[];
  status: ChecklistStatus;
  doneOn: string | null;
  /** A última inspeção, de qualquer período: diz desde quando o mensal está vencido. */
  lastDoneOn: string | null;
  doneBy: string;
  /** A empresa de quem fez a inspeção mais recente do período. */
  doneCompany: string;
  /** Quantas inspeções o período corrente já tem: o mesmo equipamento pode ser usado, e inspecionado, por mais
   * de uma pessoa no dia (20/11/2026). */
  doneCount: number;
  /** Pode ser preenchido de novo pelo link: tudo, menos a liberação já registrada (sem local). */
  canRepeat: boolean;
  /** O checklist pede o nº do equipamento ou o pavimento: pode ser preenchido de novo para outro local. */
  asksLocation: boolean;
  /** Os locais já preenchidos no período corrente (só quando `asksLocation`). */
  doneLocations: string[];
}
export type OperatorChecklistView =
  | { available: false; reason: 'not_found' | 'inactive' | 'unavailable' }
  | {
      available: true;
      today: string;
      work: { code: string; name: string };
      equipment: { name: string; equipmentType: string };
      dues: OperatorChecklistDue[];
    };
export interface OperatorRunInput {
  modelId: string;
  location?: string;
  answers: { itemId: string; answer: ChecklistAnswer; note?: string }[];
  note?: string;
  operatorName: string;
  operatorCompany: string;
  signature: string;
  photos?: ChecklistPhotoInput[];
  /** O id do preenchimento, gerado no aparelho quando o formulário abre e enviado junto (22/12/2026). O reenvio do
   * mesmo preenchimento (sinal caiu, a página recarregou) traz o mesmo id, e o servidor responde com a inspeção
   * que já gravou em vez de gravar outra. Ausente na tela aberta antes desta versão. */
  submissionId?: string;
}
/** O formato do id do preenchimento que o aparelho gera (um UUID cabe). */
export const CHECKLIST_SUBMISSION_ID = /^[A-Za-z0-9_-]{16,64}$/;
/** Pelo link, o mesmo operador não registra o mesmo checklist duas vezes em menos de um minuto: é o toque
 * dobrado ou o reenvio depois de uma queda de sinal, e não outra pessoa usando o equipamento. */
export const CHECKLIST_RESEND_MS = 60_000;
/** Janela de inspeções que a tela carrega (cobre o mês corrente e o histórico recente). */
export const CHECKLIST_WINDOW_DAYS = 120;

export const cleanChecklistText = (value: string) => value.replace(/\s+/g, ' ').trim();
/** Chave de comparação: sem acento, sem diferença de maiúsculas. "Betoneira " = "betoneira". */
export const checklistKey = (value: string) => cleanChecklistText(value).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const ISO = /^\d{4}-\d{2}-\d{2}$/;
export function isIsoDay(value: string): boolean {
  if (!ISO.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export function shiftDay(day: string, amount: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}
export const formatChecklistDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

/** O período a que um dia pertence: o próprio dia, a segunda-feira da semana ou o mês ("2026-11"). A
 * liberação não tem período: toda inspeção dela cai na mesma chave. O quadro não usa mais o mês do calendário
 * para o mensal (`inCurrentPeriod`). */
export function periodKey(frequency: ChecklistFrequency, day: string): string {
  if (frequency === 'once') return 'once';
  if (frequency === 'daily') return day;
  if (frequency === 'monthly') return day.slice(0, 7);
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay(); // 0 = domingo
  return shiftDay(day, -((weekday + 6) % 7));
}

/** A inspeção (ou a marca "não se aplica") feita em `day` ainda vale em `today`? Diário: o mesmo dia; semanal: a
 * mesma semana, de segunda a domingo; mensal: até 30 dias depois (`MONTHLY_VALID_DAYS`); liberação: sempre. */
export function inCurrentPeriod(frequency: ChecklistFrequency, day: string, today: string): boolean {
  if (frequency === 'monthly') return day <= today && day >= shiftDay(today, -MONTHLY_VALID_DAYS);
  return periodKey(frequency, day) === periodKey(frequency, today);
}
/** O último dia em que o mensal feito em `day` ainda vale; no dia seguinte ele vence. */
export const monthlyValidUntil = (day: string) => shiftDay(day, MONTHLY_VALID_DAYS);

/** O que falta, em texto curto, para o checklist sem inspeção que valha hoje: "pendente hoje", "pendente nesta
 * semana", "vencido desde 02/12" (o mensal, quando já teve uma inspeção) ou "pendente" (o mensal que nunca foi
 * feito). A liberação não tem prazo. */
export function pendingText(frequency: ChecklistFrequency, lastDoneOn: string | null): string {
  if (frequency === 'daily') return 'pendente hoje';
  if (frequency === 'weekly') return 'pendente nesta semana';
  if (frequency === 'once') return 'sem prazo: preencha quando houver liberação';
  return lastDoneOn ? `vencido desde ${formatChecklistDay(shiftDay(monthlyValidUntil(lastDoneOn), 1))}` : 'pendente';
}

export const nonConformities = (run: Pick<ChecklistRun, 'answers'>) => run.answers.filter(a => a.answer === 'nc').length;
/** As não conformidades que o TST ainda não tratou. */
export const openNonConformities = (run: Pick<ChecklistRun, 'answers'>) =>
  run.answers.filter(a => a.answer === 'nc' && !a.treatment).length;
/** A marca "não se aplica" do período: um registro sem respostas (toda inspeção de verdade tem ao menos uma,
 * porque o modelo exige ao menos um item). Não conta como inspeção em lugar nenhum. */
export const isSkippedRun = (run: Pick<ChecklistRun, 'answers'>) => run.answers.length === 0;

/** Os tipos de equipamento em uso, na grafia mais antiga de cada um, em ordem alfabética. */
export function equipmentTypes(data: Pick<ChecklistData, 'models' | 'equipment'>): string[] {
  const seen = new Map<string, string>();
  for (const source of [...data.models, ...data.equipment]) {
    const key = checklistKey(source.equipmentType);
    if (key && !seen.has(key)) seen.set(key, source.equipmentType);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

/** Os modelos ativos que valem para um equipamento, na ordem diário, semanal, mensal: os do mesmo tipo, menos
 * os que o admin tirou dele, mais os de outro tipo que o admin incluiu (16/11/2026). */
export function modelsFor(
  equipment: Pick<ChecklistEquipment, 'equipmentType'> & Partial<Pick<ChecklistEquipment, 'extraModelIds' | 'hiddenModelIds'>>,
  models: readonly ChecklistModel[],
): ChecklistModel[] {
  const key = checklistKey(equipment.equipmentType);
  const extra = new Set(equipment.extraModelIds ?? []);
  const hidden = new Set(equipment.hiddenModelIds ?? []);
  return models
    .filter(m => m.active && (checklistKey(m.equipmentType) === key ? !hidden.has(m.id) : extra.has(m.id)))
    .sort(
      (a, b) =>
        CHECKLIST_FREQUENCIES.indexOf(a.frequency) - CHECKLIST_FREQUENCIES.indexOf(b.frequency) || a.name.localeCompare(b.name, 'pt-BR'),
    );
}

/** A escolha do admin (a lista final dos modelos ligados ao QR) gravada como exceção ao tipo: o modelo do
 * tipo que ficou de fora vai para `hidden`, o de outro tipo que entrou vai para `extra`. Modelo desativado
 * não aparece na escolha e mantém a marcação que tinha, para voltar igual se for reativado. */
export function equipmentModelLinks(
  equipment: Pick<ChecklistEquipment, 'equipmentType' | 'extraModelIds' | 'hiddenModelIds'>,
  models: readonly ChecklistModel[],
  modelIds: readonly string[],
): { extraModelIds: string[]; hiddenModelIds: string[] } {
  const key = checklistKey(equipment.equipmentType);
  const chosen = new Set(modelIds);
  const extraModelIds: string[] = [];
  const hiddenModelIds: string[] = [];
  for (const model of models) {
    const sameType = checklistKey(model.equipmentType) === key;
    const linked = model.active
      ? chosen.has(model.id)
      : sameType
        ? !equipment.hiddenModelIds.includes(model.id)
        : equipment.extraModelIds.includes(model.id);
    if (sameType && !linked) hiddenModelIds.push(model.id);
    if (!sameType && linked) extraModelIds.push(model.id);
  }
  return { extraModelIds, hiddenModelIds };
}

/** `nonconforming`: há não conformidade sem tratativa do TST. `treated`: todas as não conformidades do período
 * foram tratadas (liberado com justificativa). `skipped`: marcado "não se aplica" no período, sem inspeção.
 * `on_demand`: liberação ainda não registrada, sem prazo nem cobrança (01/12/2026). */
export type ChecklistStatus = 'pending' | 'done' | 'nonconforming' | 'treated' | 'skipped' | 'on_demand';
/** Não há inspeção que valha hoje para abrir: pendente, marcado "não se aplica" (quem for usar o equipamento
 * preenche mesmo assim, e a inspeção vale mais que a marca) ou liberação ainda não registrada. */
export const awaitsRun = (status: ChecklistStatus) => status === 'pending' || status === 'skipped' || status === 'on_demand';
export interface ChecklistDue {
  equipment: ChecklistEquipment;
  model: ChecklistModel;
  status: ChecklistStatus;
  /** A inspeção mais recente do período corrente, quando há. */
  run: ChecklistRun | null;
  /** Todas as inspeções do período corrente, da mais recente para a mais antiga: mais de uma quando o modelo
   * pede o local (uma por nº de equipamento ou pavimento). */
  periodRuns: ChecklistRun[];
  /** A marca "não se aplica" do período corrente, quando há (mesmo que depois alguém tenha inspecionado). */
  skip: ChecklistRun | null;
  /** A última inspeção deste modelo neste equipamento, de qualquer período (dentro da janela carregada). */
  lastDoneOn: string | null;
}
export interface ChecklistBoardRow {
  equipment: ChecklistEquipment;
  dues: ChecklistDue[];
}

/** O quadro do dia: para cada equipamento ativo, cada checklist ligado a ele (`modelsFor`) e a situação no
 * período corrente (o dia, a semana de segunda a domingo, os últimos 30 dias no mensal ou, na liberação, todas as
 * inspeções). Equipamento sem modelo aparece sem checklists. */
export function checklistBoard(data: ChecklistData, today: string): ChecklistBoardRow[] {
  const byPair = new Map<string, ChecklistRun[]>();
  for (const run of data.runs) {
    const key = `${run.equipmentId}|${run.modelId}`;
    const list = byPair.get(key);
    if (list) list.push(run);
    else byPair.set(key, [run]);
  }
  return data.equipment
    .filter(e => e.active)
    .sort((a, b) => a.equipmentType.localeCompare(b.equipmentType, 'pt-BR') || a.name.localeCompare(b.name, 'pt-BR', { numeric: true }))
    .map(equipment => ({
      equipment,
      dues: modelsFor(equipment, data.models).map(model => {
        const runs = (byPair.get(`${equipment.id}|${model.id}`) ?? [])
          .slice()
          .sort((a, b) => b.doneOn.localeCompare(a.doneOn) || b.createdAt.localeCompare(a.createdAt));
        const inPeriod = runs.filter(r => inCurrentPeriod(model.frequency, r.doneOn, today));
        const periodRuns = inPeriod.filter(r => !isSkippedRun(r));
        const skip = inPeriod.find(isSkippedRun) ?? null;
        const run = periodRuns[0] ?? null;
        // Com mais de uma inspeção no período, basta uma não conformidade sem tratativa para o checklist ficar
        // vermelho; com todas tratadas pelo TST, fica "tratada". A inspeção vale mais que a marca "não se aplica".
        // A liberação sem registro não é pendência: é preenchida quando houver a situação.
        const status: ChecklistStatus = !run
          ? model.frequency === 'once'
            ? 'on_demand'
            : skip
              ? 'skipped'
              : 'pending'
          : periodRuns.some(r => openNonConformities(r) > 0)
            ? 'nonconforming'
            : periodRuns.some(r => nonConformities(r) > 0)
              ? 'treated'
              : 'done';
        return { equipment, model, status, run, periodRuns, skip, lastDoneOn: runs.find(r => !isSkippedRun(r))?.doneOn ?? null };
      }),
    }));
}

export interface ChecklistSummary {
  equipment: number;
  /** Checklists devidos no período corrente, por periodicidade: quantos existem e quantos faltam. O marcado
   * "não se aplica" não é devido: fica fora dos dois números. A liberação não tem prazo (01/12/2026): `once` fica
   * sempre zerado, e os dashboards, que somam as periodicidades, deixam de cobrá-la. */
  due: Record<ChecklistFrequency, { total: number; pending: number }>;
  /** Liberações ligadas aos equipamentos e quantas delas já têm registro. */
  releases: { total: number; done: number };
  /** Checklists do período corrente com não conformidade ainda sem tratativa do TST. */
  nonconforming: number;
  /** Checklists do período corrente em que toda não conformidade já foi tratada pelo TST. */
  treated: number;
  /** Checklists marcados "não se aplica" no período corrente. */
  skipped: number;
  /** Equipamentos ativos sem nenhum checklist ligado ao QR. */
  withoutModel: number;
}
export function checklistSummary(board: readonly ChecklistBoardRow[]): ChecklistSummary {
  const summary: ChecklistSummary = {
    equipment: board.length,
    due: {
      daily: { total: 0, pending: 0 },
      weekly: { total: 0, pending: 0 },
      monthly: { total: 0, pending: 0 },
      once: { total: 0, pending: 0 },
    },
    releases: { total: 0, done: 0 },
    nonconforming: 0,
    treated: 0,
    skipped: 0,
    withoutModel: 0,
  };
  for (const row of board) {
    if (!row.dues.length) summary.withoutModel += 1;
    for (const due of row.dues) {
      if (due.status === 'skipped') {
        summary.skipped += 1;
        continue;
      }
      if (due.model.frequency === 'once') {
        summary.releases.total += 1;
        if (due.run) summary.releases.done += 1;
      } else {
        summary.due[due.model.frequency].total += 1;
        if (due.status === 'pending') summary.due[due.model.frequency].pending += 1;
      }
      if (due.status === 'nonconforming') summary.nonconforming += 1;
      if (due.status === 'treated') summary.treated += 1;
    }
  }
  return summary;
}

/** "José da Silva (Construtora X)": o operador com a empresa, como aparece no histórico e no aviso ao TST. */
export const operatorLabel = (run: Pick<ChecklistRun, 'operatorName' | 'operatorCompany'>): string =>
  run.operatorName && run.operatorCompany ? `${run.operatorName} (${run.operatorCompany})` : run.operatorName || run.operatorCompany;

/** Os locais (nº do equipamento ou pavimento) de um conjunto de inspeções, sem repetir, em ordem. */
export function doneLocations(runs: readonly Pick<ChecklistRun, 'location'>[]): string[] {
  const seen = new Map<string, string>();
  for (const run of runs) if (run.location && !seen.has(checklistKey(run.location))) seen.set(checklistKey(run.location), run.location);
  return [...seen.values()].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
}

/** As inspeções mais recentes primeiro (dia, depois hora de gravação). */
export const recentRuns = (runs: readonly ChecklistRun[]): ChecklistRun[] =>
  runs.slice().sort((a, b) => b.doneOn.localeCompare(a.doneOn) || b.createdAt.localeCompare(a.createdAt));

/** A visão do operador para um equipamento, a partir do quadro: sem ids internos além do modelo. */
export function operatorDues(data: ChecklistData, equipmentId: string, today: string): OperatorChecklistDue[] {
  const row = checklistBoard(data, today).find(r => r.equipment.id === equipmentId);
  return (row?.dues ?? []).map(due => ({
    modelId: due.model.id,
    name: due.model.name,
    frequency: due.model.frequency,
    items: due.model.items,
    status: due.status,
    doneOn: due.run?.doneOn ?? null,
    lastDoneOn: due.lastDoneOn,
    doneBy: due.run?.operatorName ?? '',
    doneCompany: due.run?.operatorCompany ?? '',
    doneCount: due.periodRuns.length,
    // Desde 01/12/2026 a liberação também se repete: é registrada a cada situação.
    canRepeat: true,
    asksLocation: due.model.asksLocation,
    doneLocations: due.model.asksLocation ? doneLocations(due.periodRuns) : [],
  }));
}

// ─── Rascunho do preenchimento pelo QR, guardado no aparelho (22/12/2026) ───────────────────────────────
// O celular do operador recarrega a página com facilidade (a câmera tira o navegador da memória, o sinal cai, a
// aba é fechada sem querer), e as respostas iam embora. Elas ficam no `localStorage` do aparelho até o envio
// confirmar, por equipamento, checklist e dia. Aqui fica só a parte pura (forma, conferência e limites); quem lê e
// grava no navegador é `operator-app.tsx`. Nada disto vai ao servidor.

export const CHECKLIST_DRAFT_PREFIX = 'obra360.checklist.rascunho.';
/** A chave leva só o começo do segredo do QR (o bastante para separar os equipamentos), e não o link inteiro. */
export const checklistDraftKey = (token: string, modelId: string) => `${CHECKLIST_DRAFT_PREFIX}${token.slice(0, 16)}.${modelId}`;
/** As fotos vão em chave própria: são grandes, e assim digitar uma observação não regrava as fotos. */
export const checklistDraftPhotosKey = (token: string, modelId: string) => `${checklistDraftKey(token, modelId)}.fotos`;
/** Teto das fotos guardadas num rascunho, em caracteres de base64 (~1,1 MB de JPEG). O `localStorage` do celular
 * tem perto de 5 MB para o site inteiro: acima disto as fotos ficam fora do rascunho e são tiradas de novo. */
export const CHECKLIST_DRAFT_PHOTO_CHARS = 1_500_000;

export interface OperatorChecklistDraft {
  v: 1;
  /** O dia (o do servidor, que a tela recebe) em que o rascunho foi escrito. Pelo QR só se registra hoje: o
   * rascunho de outro dia não volta. */
  day: string;
  modelId: string;
  /** O id do preenchimento: o reenvio depois de recarregar leva o mesmo. */
  submissionId: string;
  /** O formulário estava aberto na última gravação: ao recarregar, a tela volta direto para ele. */
  open: boolean;
  answers: Record<string, { answer?: ChecklistAnswer; note: string }>;
  note: string;
  location: string;
  operatorName: string;
  operatorCompany: string;
  /** Quantas fotos o formulário tinha. Se voltarem menos, a tela avisa que é preciso tirar de novo. */
  photoCount: number;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const draftText = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '');
function parseJson(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return isPlainObject(value) ? value : null;
  } catch {
    return null;
  }
}

/** Lê o rascunho guardado, desconfiando de tudo (o `localStorage` é do aparelho, qualquer coisa pode estar lá):
 * só volta o que é deste checklist e de hoje, com as respostas dos itens que o checklist ainda tem e os textos
 * dentro dos limites. Qualquer coisa fora da forma devolve `null`, e o formulário abre em branco. */
export function parseChecklistDraft(
  raw: string | null | undefined,
  expect: { day: string; modelId: string; items: readonly ChecklistModelItem[] },
): OperatorChecklistDraft | null {
  const draft = parseJson(raw);
  if (!draft || draft.v !== 1 || draft.day !== expect.day || draft.modelId !== expect.modelId) return null;
  if (typeof draft.submissionId !== 'string' || !CHECKLIST_SUBMISSION_ID.test(draft.submissionId)) return null;
  const given = isPlainObject(draft.answers) ? draft.answers : {};
  const answers: OperatorChecklistDraft['answers'] = {};
  for (const item of expect.items) {
    const entry = Object.hasOwn(given, item.id) ? given[item.id] : undefined;
    if (!isPlainObject(entry)) continue;
    const answer = CHECKLIST_ANSWERS.find(option => option === entry.answer);
    const note = draftText(entry.note, CHECKLIST_LIMITS.note);
    if (answer || note) answers[item.id] = { ...(answer ? { answer } : {}), note };
  }
  const photoCount = typeof draft.photoCount === 'number' && Number.isInteger(draft.photoCount) ? draft.photoCount : 0;
  return {
    v: 1,
    day: expect.day,
    modelId: expect.modelId,
    submissionId: draft.submissionId,
    open: draft.open === true,
    answers,
    note: draftText(draft.note, CHECKLIST_LIMITS.note),
    location: draftText(draft.location, CHECKLIST_LIMITS.location),
    operatorName: draftText(draft.operatorName, CHECKLIST_LIMITS.operator),
    operatorCompany: draftText(draft.operatorCompany, CHECKLIST_LIMITS.company),
    photoCount: Math.min(Math.max(photoCount, 0), CHECKLIST_LIMITS.photos),
  };
}

/** O rascunho tem algo que valha trazer de volta? Só o nome e a empresa não contam: esses o aparelho já lembra. */
export const checklistDraftHasContent = (draft: OperatorChecklistDraft): boolean =>
  Object.keys(draft.answers).length > 0 || !!draft.note.trim() || !!draft.location.trim() || draft.photoCount > 0;

/** As fotos que cabem no rascunho, na ordem, até o teto: a que estouraria fica de fora, com as seguintes. */
export function checklistDraftPhotosToKeep(
  photos: readonly ChecklistPhotoInput[],
  budget: number = CHECKLIST_DRAFT_PHOTO_CHARS,
): { id: string; data: string }[] {
  const kept: { id: string; data: string }[] = [];
  let used = 0;
  for (const photo of photos) {
    if (!photo.data || used + photo.data.length > budget) break;
    used += photo.data.length;
    kept.push({ id: photo.id, data: photo.data });
  }
  return kept;
}
export const serializeChecklistDraftPhotos = (day: string, photos: readonly { id: string; data: string }[]) =>
  JSON.stringify({ v: 1, day, photos });
/** As fotos guardadas com o rascunho de hoje: só JPEG em base64, dentro do limite do envio e com id de formato
 * conhecido (o mesmo que o servidor aceita), sem repetir, até o máximo de fotos da inspeção. */
export function parseChecklistDraftPhotos(raw: string | null | undefined, day: string): { id: string; data: string }[] {
  const stored = parseJson(raw);
  if (!stored || stored.v !== 1 || stored.day !== day || !Array.isArray(stored.photos)) return [];
  const photos: { id: string; data: string }[] = [];
  for (const photo of stored.photos as unknown[]) {
    if (photos.length >= CHECKLIST_LIMITS.photos) break;
    if (!isPlainObject(photo) || typeof photo.id !== 'string' || typeof photo.data !== 'string') continue;
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(photo.id) || photos.some(other => other.id === photo.id)) continue;
    if (photo.data.length > CHECKLIST_LIMITS.photoData || !isJpegBase64(photo.data)) continue;
    photos.push({ id: photo.id, data: photo.data });
  }
  return photos;
}
/** O que está guardado nesta chave já não serve (é de outro dia ou está fora da forma)? A tela apaga ao abrir,
 * para o aparelho não acumular rascunhos velhos. Vale para a chave das respostas e para a das fotos. */
export const isStaleChecklistDraft = (raw: string | null | undefined, today: string): boolean => parseJson(raw)?.day !== today;
