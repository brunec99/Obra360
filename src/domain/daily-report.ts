import { formatDay } from './headcount';
import type { SiengeAccount, SiengeDailyMode } from './sienge-account';
import type { UnlinkedCompany } from './sienge-crew-match';
import type { SiengeCrewLine } from './sienge-daily-report';

/** Diário de Obra (2.4), 24/11/2026. O diário do dia é preenchido no Obra 360 e enviado ao Sienge pela API
 * REST `construction-daily-report`, com o botão "Enviar" (decisão do usuário: nada sai sozinho).
 *
 * Decisões que este arquivo fixa:
 * - Um diário por obra e dia (`unique (work_id, report_date)`).
 * - A mão de obra do diário É o histograma do dia (`headcount_entries`): o diário não guarda equipes, lê as
 *   linhas da aba 2.2. Desde 04/12/2026 o diário só LÊ: quem preenche o dia é a lista de presença copiada no
 *   Histograma, e o envio ao Sienge exige mão de obra no dia (`dailyCrewsBlocking`). Ao Sienge ela vai por
 *   empresa (tipo de equipe), somando as funções.
 * - Depois de enviado, o diário fica travado. O Sienge não tem rota para corrigir clima, jornada,
 *   pluviométrico e observações; corrigir é excluir do Sienge e reabrir (só admin). Foto nova pode entrar
 *   depois do envio, porque o Sienge aceita anexo a qualquer momento.
 * - Fica fora do snapshot do planejamento, como o histograma e a terminalidade. */

export const DAILY_SHIFT_KEYS = ['morning', 'afternoon', 'night'] as const;
export type DailyShiftKey = (typeof DAILY_SHIFT_KEYS)[number];
export const DAILY_SHIFT_LABEL: Record<DailyShiftKey, string> = { morning: 'Manhã', afternoon: 'Tarde', night: 'Noite' };
/** Jornada sugerida quando a obra ainda não tem diário com o turno (a que o Atmos lançava no Sienge). Depois
 * do primeiro diário, vale a jornada do último (`dailyShiftSuggestion`). */
export const DAILY_SHIFT_DEFAULT: Record<DailyShiftKey, { startTime: string; finishTime: string }> = {
  morning: { startTime: '08:00', finishTime: '12:00' },
  afternoon: { startTime: '13:00', finishTime: '17:00' },
  night: { startTime: '18:00', finishTime: '22:00' },
};

export const DAILY_WEATHER_KEYS = ['fine', 'light_rain', 'heavy_rain', 'unworkable'] as const;
export type DailyWeather = (typeof DAILY_WEATHER_KEYS)[number];
export const DAILY_WEATHER_LABEL: Record<DailyWeather, string> = {
  fine: 'Aberto',
  light_rain: 'Chuva leve',
  heavy_rain: 'Chuva forte',
  unworkable: 'Impraticável',
};

export const DAILY_EQUIPMENT_STATUS = ['in_use', 'idle', 'out_of_order'] as const;
export type DailyEquipmentStatus = (typeof DAILY_EQUIPMENT_STATUS)[number];
export const DAILY_EQUIPMENT_STATUS_LABEL: Record<DailyEquipmentStatus, string> = {
  in_use: 'Em uso',
  idle: 'Parado',
  out_of_order: 'Quebrado',
};

export const DAILY_UNITS = ['', 'm2', 'm3', 'm', 'un', 'kg', 't', 'vb'] as const;

/** Limites: os do Sienge onde ele os declara, e tetos de bom senso no resto. */
export const DAILY_LIMITS = {
  notes: 4000,
  taskDescription: 200,
  taskNotes: 4000,
  eventDescription: 4000,
  photoDescription: 500,
  tasks: 60,
  events: 30,
  equipments: 40,
  crews: 80,
  photos: 30,
  /** Exclusivo: o Sienge aceita de 0 até menos que 9999,99. */
  rainfallMax: 9999.99,
  quantityDecimals: 4,
  equipmentQuantity: 999,
  siengeUserCode: 60,
} as const;

export interface DailyShift {
  key: DailyShiftKey;
  /** `HH:mm`. */
  startTime: string;
  finishTime: string;
  weather: DailyWeather;
}

export interface DailyTask {
  id: string;
  description: string;
  quantity: number | null;
  unit: string;
  /** Local da obra (`lob_locals.id`), ou nulo. */
  localId: string | null;
  notes: string;
  /** Compromisso do curto prazo de onde a atividade veio, ou nulo se foi digitada. */
  commitmentId: string | null;
}

export interface DailyEvent {
  id: string;
  /** Código do tipo de ocorrência no Sienge. */
  typeId: number;
  /** Descrição do tipo no momento do lançamento, para mostrar sem depender do Sienge. */
  typeLabel: string;
  description: string;
}

export interface DailyEquipment {
  id: string;
  /** Código do tipo de equipamento no Sienge. */
  typeId: number;
  typeLabel: string;
  quantity: number;
  status: DailyEquipmentStatus;
}

/** Uma linha de mão de obra do dia: é uma linha do histograma (empresa × função). */
export interface DailyCrew {
  company: string;
  role: string;
  quantity: number;
}

/** O que a pessoa edita no diário, fora mão de obra e fotos. */
export interface DailyContent {
  shifts: DailyShift[];
  /** Índice pluviométrico em mm, ou nulo se não informado. */
  rainfall: number | null;
  notes: string;
  tasks: DailyTask[];
  events: DailyEvent[];
  equipments: DailyEquipment[];
}

export type DailyReportStatus = 'draft' | 'sent';

export interface DailyReport extends DailyContent {
  id: string;
  workId: string;
  /** `yyyy-MM-dd`. */
  date: string;
  status: DailyReportStatus;
  /** Empreendimento e número do diário no Sienge, preenchidos no envio. */
  siengeBuildingId: number | null;
  siengeId: number | null;
  sentAt: string | null;
  sentBy: string | null;
  /** Última recusa do Sienge, com a mensagem pronta para a tela; vazio quando não houve. */
  lastError: string;
  /** Sobe a cada gravação: a tela manda a que leu e o servidor recusa se outra pessoa gravou antes. */
  version: number;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}

export type DailyPhotoSiengeStatus = 'pending' | 'sent' | 'error';

export interface DailyPhoto {
  id: string;
  reportId: string;
  workId: string;
  storagePath: string;
  thumbPath: string;
  description: string;
  /** Local da obra (`lob_locals.id`). Sem local a foto não entra no Relatório Fotográfico do Sienge. */
  localId: string | null;
  showInReports: boolean;
  siengeStatus: DailyPhotoSiengeStatus;
  siengeError: string;
  createdBy: string;
  createdAt: string;
}
/** Foto com os endereços assinados (1 h) para a tela. */
export type DailyPhotoView = DailyPhoto & { url: string | null; thumbUrl: string | null };

/** Caminhos no bucket privado `diario`. */
export const DAILY_BUCKET = 'diario';
export const dailyPhotoPaths = (workId: string, reportId: string, photoId: string) => ({
  storagePath: `${workId}/${reportId}/${photoId}.jpg`,
  thumbPath: `${workId}/${reportId}/${photoId}-thumb.jpg`,
});

/* ---------- comandos (POST /api/diario/commands?workId=) ---------- */

export type DailyReportCommand =
  /** Grava o rascunho inteiro do dia. Cria o diário se o dia ainda não tem (`id` é escolhido pela tela, para
   * o rascunho sem sinal já ter o id das fotos). `baseVersion` é a versão lida, ou nulo ao criar. Desde
   * 04/12/2026 não leva mão de obra: um aparelho com fila antiga ainda manda `crews`, e o servidor ignora. */
  | {
      type: 'save_report';
      workId: string;
      id: string;
      date: string;
      baseVersion: number | null;
      content: DailyContent;
    }
  /** Só rascunho. Leva as fotos junto. */
  | { type: 'delete_report'; id: string }
  /** Os dois arquivos já estão no bucket (URL assinada de `/api/diario/upload-url`). Vale também depois do envio. */
  | { type: 'add_photo'; id: string; reportId: string; description: string; localId: string | null; showInReports: boolean }
  /** Só enquanto a foto não foi ao Sienge. */
  | { type: 'update_photo'; id: string; description: string; localId: string | null; showInReports: boolean }
  | { type: 'delete_photo'; id: string }
  /** Liga um local da obra ao código do local no Sienge (nulo desfaz). */
  | { type: 'link_local'; workId: string; localId: string; siengeSiteId: number | null }
  /** Liga uma empresa do histograma ao tipo de equipe do Sienge (nulo desfaz). Vale para todas as obras da mesma
   * conta do Sienge. Nas obras da Dreamis (modo `resource`), `company` é a função e `crewTypeId`, o insumo. */
  | { type: 'link_company'; company: string; crewTypeId: number | null }
  /** O código de usuário do Sienge de quem está logado (vai como responsável do diário). */
  | { type: 'set_sienge_user'; code: string };

export type DailyReportTarget = { workId: string } | { reportId: string } | { photoId: string } | { global: true };

/** O que um comando grava. Só os campos não nulos têm efeito. */
export interface DailyReportMutation {
  workId: string;
  /** Linha completa do diário a inserir (`version` 1) ou atualizar (`version` = lida + 1). */
  saveReport: DailyReport | null;
  /** Versão que a linha precisa ter no banco para `saveReport` valer; nulo = inserção. */
  expectVersion: number | null;
  deleteReportId: string | null;
  insertPhoto: DailyPhoto | null;
  updatePhoto: DailyPhoto | null;
  deletePhotoId: string | null;
  /** Arquivos do bucket a apagar depois da gravação. */
  removeFiles: string[];
  localLink: { localId: string; siengeSiteId: number | null } | null;
  companyLink: { companyKey: string; company: string; crewTypeId: number | null } | null;
  siengeUser: { userId: string; code: string } | null;
}

/** O que o planejador de comandos recebe: o diário e as fotos do alvo e os locais da obra. O histograma não
 * entra desde 04/12/2026: o diário não grava mais mão de obra. */
export interface DailyReportPlanData {
  /** O diário da data (ou o do comando), se existir. */
  report: DailyReport | null;
  photos: DailyPhoto[];
  /** Ids dos locais da obra, para recusar local de outra obra. */
  localIds: string[];
}

/** A mão de obra do diário vem da lista de presença do Histograma (2.2), 04/12/2026: sem equipe no dia, o envio ao
 * Sienge para com este motivo (a rota de envio e a conferência da tela usam o mesmo texto). */
export const dailyCrewsMissingMessage = (date: string) =>
  `Monte e copie a lista de presença de ${formatDay(date, false)} no Histograma (2.2) antes de enviar: a mão de obra do diário vem de lá.`;
export const dailyCrewsBlocking = (date: string, crews: readonly DailyCrew[]): string | null =>
  crews.some(crew => crew.quantity > 0) ? null : dailyCrewsMissingMessage(date);

/* ---------- leituras de apoio e ligações com o Sienge ---------- */

export interface SiengeOption {
  id: number;
  label: string;
}
export interface DailyLocal {
  id: string;
  name: string;
  /** Código do local no Sienge, ou nulo se ainda não foi ligado. */
  siengeSiteId: number | null;
}
/** Uma ligação da mão de obra com o Sienge, feita à mão pelo administrador, por conta do Sienge (05/12/2026).
 * Na ATR (modo `type`) é empresa → tipo de equipe; na Dreamis (modo `resource`) é FUNÇÃO → insumo de mão de
 * obra: aí `company` guarda a função ("Mestre") e `crewTypeId`, o código do insumo (11, "Mestre Geral"). */
export interface DailyCompanyLink {
  /** `headcountKey` da empresa (ou da função, no modo `resource`). */
  companyKey: string;
  company: string;
  crewTypeId: number;
}

export interface DailySupport {
  /** De qual Sienge é a obra (`work_settings.sienge_account`, 05/12/2026): 'atr' ou 'dreamis' (Tauá). */
  siengeAccount: SiengeAccount;
  /** Como a MÃO DE OBRA desta obra vai ao Sienge: `type` (uma linha por empresa, tipo de equipe) ou `resource` (uma
   * linha por função, insumo de mão de obra do orçamento da obra). Padrão da conta (`SIENGE_DAILY_MODE`: ATR
   * `type`, Dreamis `resource`) ou o escolhido em Configurações da obra (08/12/2026, `siengeCrewMode`). */
  dailyMode: SiengeDailyMode;
  /** Como o EQUIPAMENTO vai: sempre o padrão da conta (`siengeEquipmentMode`). Pacote antigo guardado no aparelho
   * pode não ter o campo: aí é o mesmo de `dailyMode`, como antes de 08/12/2026. */
  equipmentMode?: SiengeDailyMode;
  /** Empreendimento do Sienge ligado à obra (`work_settings.sienge_building_id`), ou nulo. */
  siengeBuildingId: number | null;
  /** As variáveis do Sienge da conta da obra estão no servidor. */
  siengeConfigured: boolean;
  eventTypes: SiengeOption[];
  /** `dailyMode` `type`: tipos de equipe. `resource`: insumos de MÃO DE OBRA (categoria LABOR) do orçamento da obra,
   * os usados nos diários recentes primeiro. Desde 08/12/2026 só LABOR: a API do Sienge recusa outra categoria em
   * `crews[]` ("O insumo Operador de maquinário não é do tipo esperado", Tauá, 08/12/2026). */
  crewTypes: SiengeOption[];
  /** `equipmentMode` `type`: tipos de equipamento. `resource`: insumos de equipamento do orçamento da obra. */
  equipmentTypes: SiengeOption[];
  /** Locais cadastrados no Sienge para a obra; nulo quando a consulta não está liberada (403) ou falhou. */
  sites: SiengeOption[] | null;
  /** Por que alguma lista do Sienge veio vazia, em texto para a tela; vazio quando deu tudo certo. */
  supportError: string;
  locals: DailyLocal[];
  companyLinks: DailyCompanyLink[];
  /** Compromissos do curto prazo da semana da data. */
  commitments: { id: string; name: string; supplier: string; localId: string | null }[];
  /** Código de usuário do Sienge de quem está logado; vazio se ainda não informou. Sem ele o envio é
   * impedido: é o que liga a pessoa ao Sienge (vai como responsável do diário). */
  siengeUserCode: string;
  /** Usuários ativos do Sienge que parecem ser de quem está logado (mesmo e-mail, ou nome e e-mail
   * parecidos com o login), o mais provável primeiro, com o nome do dono: a tela oferece "Sou eu". A lista
   * inteira de usuários do Sienge não vem para a tela. */
  siengeUserMatches: { code: string; name: string }[];
}

export interface DailyDaySummary {
  date: string;
  status: DailyReportStatus;
  siengeId: number | null;
  photos: number;
  photosPending: number;
}

/** A lista de presença de um turno do dia, para a conferência do envio (14/12/2026, regra 12 do modelo): quantas
 * pessoas e a hora da última mudança, para quem envia ver se a lista da tarde já entrou. */
export interface DailyPresenceSummary {
  shift: 'manha' | 'tarde';
  people: number;
  updatedAt: string;
}

/** GET /api/diario?workId=&date= */
export type DailyReportResponse =
  | { available: false }
  | {
      available: true;
      /** Pode preencher e enviar (tem o módulo e não é do papel consulta). */
      canEdit: boolean;
      /** Pode excluir do Sienge e reabrir (admin). */
      canAdmin: boolean;
      today: string;
      date: string;
      report: DailyReport | null;
      photos: DailyPhotoView[];
      /** Mão de obra do dia, lida do histograma (só leitura no diário desde 04/12/2026). */
      crews: DailyCrew[];
      /** Diários dos 60 dias até a data, do mais novo para o mais antigo. */
      days: DailyDaySummary[];
      support: DailySupport;
      /** O que o dia aproveita dos diários anteriores (14/12/2026). Opcional: falha na leitura não derruba a rota. */
      previous?: DailyPrevious;
      /** Empresa sem ligação com o Sienge (14/12/2026). Todos opcionais: pacote antigo guardado no aparelho não tem.
       * - `presence`: as listas de presença do dia (manhã e tarde), com pessoas e hora da última mudança;
       * - `unlinked`: as empresas (ou funções) dos últimos 30 dias sem ligação nem nome igual no Sienge, para o aviso
       *   do topo (só com a obra ligada a um empreendimento e a lista do Sienge carregada);
       * - `sentCrews`: a mão de obra como foi no envio (0077; nulo em diário enviado antes dela);
       * - `crewsChangedAt`: a última mudança na Folha do dia (lista de presença), para o aviso "a lista mudou depois
       *   do envio". */
      presence?: DailyPresenceSummary[];
      unlinked?: UnlinkedCompany[];
      sentCrews?: SiengeCrewLine[] | null;
      crewsChangedAt?: string | null;
    };

/** Resposta de POST /api/diario/commands: o estado novo do que o comando tocou. */
export interface DailyCommandResult {
  report?: DailyReport | null;
  photo?: DailyPhotoView | null;
  deletedPhotoId?: string;
  deletedReportId?: string;
  crews?: DailyCrew[];
  locals?: DailyLocal[];
  companyLinks?: DailyCompanyLink[];
  siengeUserCode?: string;
}

/** POST /api/diario/enviar { workId, reportId }: cria o diário no Sienge (se ainda não criou) e devolve as
 * fotos que faltam. POST /api/diario/enviar/foto { workId, photoId }: manda uma foto. */
export interface DailySendResult {
  report: DailyReport;
  pendingPhotoIds: string[];
}
export interface DailySendPhotoResult {
  photo: DailyPhotoView;
}

export const DAILY_READ_ONLY_MESSAGE = 'Seu perfil é de consulta: você vê o diário, mas não preenche nem envia.';
export const DAILY_SENT_MESSAGE =
  'Este diário já foi enviado ao Sienge e está travado. Para corrigir, um administrador precisa excluí-lo do Sienge e reabrir.';

/** Jornada de um turno: `HH:mm` a `HH:mm`. */
export type DailyShiftTimes = Partial<Record<DailyShiftKey, { startTime: string; finishTime: string }>>;

/** O que o diário de um dia aproveita dos diários anteriores da obra (14/12/2026, sugestões de quem preenche):
 * - `equipments`: o último diário antes da data que teve equipamento, para o botão "Copiar anterior";
 * - `shiftTimes`: a jornada de cada turno no último diário que teve aquele turno. O diário novo sugere esses
 *   horários no lugar dos fixos (`DAILY_SHIFT_DEFAULT`): a obra que entra às 7h lança 07:00 uma vez e os
 *   próximos dias já vêm assim. */
export interface DailyPrevious {
  equipments: { date: string; equipments: DailyEquipment[] } | null;
  shiftTimes: DailyShiftTimes;
}

export const EMPTY_DAILY_PREVIOUS: DailyPrevious = { equipments: null, shiftTimes: {} };

const SHIFT_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Monta `DailyPrevious` dos diários anteriores, do mais novo para o mais antigo. Linha com horário fora do
 * formato ou com o fim antes do início não conta (o servidor não grava assim, mas o banco é lido como veio). */
export function dailyPreviousOf(
  rows: readonly { date: string; shifts: readonly DailyShift[]; equipments: readonly DailyEquipment[] }[],
): DailyPrevious {
  const ordered = [...rows].sort((a, b) => b.date.localeCompare(a.date));
  const withEquipment = ordered.find(row => row.equipments.length > 0);
  const shiftTimes: DailyShiftTimes = {};
  for (const row of ordered)
    for (const shift of row.shifts) {
      if (!DAILY_SHIFT_KEYS.includes(shift.key) || shiftTimes[shift.key]) continue;
      if (!SHIFT_TIME.test(shift.startTime) || !SHIFT_TIME.test(shift.finishTime) || shift.finishTime <= shift.startTime) continue;
      shiftTimes[shift.key] = { startTime: shift.startTime, finishTime: shift.finishTime };
    }
  return {
    equipments: withEquipment
      ? {
          date: withEquipment.date,
          equipments: withEquipment.equipments.map(({ id, typeId, typeLabel, quantity, status }) => ({
            id,
            typeId,
            typeLabel,
            quantity,
            status,
          })),
        }
      : null,
    shiftTimes,
  };
}

/** Jornada sugerida ao ligar um turno: a do último diário da obra que teve o turno; sem ele, a fixa. */
export const dailyShiftSuggestion = (key: DailyShiftKey, shiftTimes: DailyShiftTimes = {}) => shiftTimes[key] ?? DAILY_SHIFT_DEFAULT[key];

/** "Copiar anterior" nos equipamentos: acrescenta ao dia as linhas do diário anterior (tipo, quantidade e
 * situação) que o dia ainda não tem. Linha igual é a do mesmo tipo e da mesma situação, então clicar duas
 * vezes não duplica nada. Respeita o limite de linhas do diário. `newId` dá o id de cada linha copiada. */
export function copyPreviousEquipments(
  current: readonly DailyEquipment[],
  previous: readonly DailyEquipment[],
  newId: () => string,
): DailyEquipment[] {
  const key = (equipment: DailyEquipment) => `${equipment.typeId}|${equipment.status}`;
  const present = new Set(current.map(key));
  const out = [...current];
  for (const equipment of previous) {
    if (out.length >= DAILY_LIMITS.equipments) break;
    if (present.has(key(equipment))) continue;
    present.add(key(equipment));
    out.push({ ...equipment, id: newId() });
  }
  return out;
}

export const emptyDailyContent = (shiftTimes: DailyShiftTimes = {}): DailyContent => ({
  shifts: [
    { key: 'morning', ...dailyShiftSuggestion('morning', shiftTimes), weather: 'fine' },
    { key: 'afternoon', ...dailyShiftSuggestion('afternoon', shiftTimes), weather: 'fine' },
  ],
  rainfall: null,
  notes: '',
  tasks: [],
  events: [],
  equipments: [],
});

export const dailyContentOf = (report: DailyContent): DailyContent => ({
  shifts: report.shifts,
  rainfall: report.rainfall,
  notes: report.notes,
  tasks: report.tasks,
  events: report.events,
  equipments: report.equipments,
});
