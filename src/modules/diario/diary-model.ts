import {
  DAILY_EQUIPMENT_STATUS_LABEL,
  DAILY_LIMITS,
  DAILY_SHIFT_KEYS,
  DAILY_SHIFT_LABEL,
  DAILY_WEATHER_LABEL,
  dailyContentOf,
  dailyCrewsBlocking,
  dailyPhotoPaths,
  emptyDailyContent,
  type DailyCommandResult,
  type DailyContent,
  type DailyCrew,
  type DailyDaySummary,
  type DailyEquipment,
  type DailyEvent,
  type DailyLocal,
  type DailyPhoto,
  type DailyPhotoView,
  type DailyPresenceSummary,
  type DailyPrevious,
  type DailyReport,
  type DailyReportCommand,
  type DailyReportResponse,
  type DailyShift,
  type DailySupport,
  type DailyTask,
} from '@/domain/daily-report';
import { addDays, cleanHeadcountName, formatDay, HEADCOUNT_LIMITS, headcountKey, weekdayName } from '@/domain/headcount';
import { brasiliaTime, PRESENCE_SHIFTS, SHIFT_LABEL } from '@/domain/presence';
import type { SiengeDailyMode } from '@/domain/sienge-account';
import type { UnlinkedCompany } from '@/domain/sienge-crew-match';
import {
  buildSiengeDailyReport,
  crewLinkName,
  isDailyOwnCompany,
  isDailyShiftTimeValid,
  resolveCrewLink,
  resolveCrewRoute,
  resolveCrewTypeId,
  WILDCARD_CREW_KEY,
  type SiengeBuildResult,
  type SiengeCrewCount,
  type SiengeCrewLine,
  type SiengeCrewVia,
} from '@/domain/sienge-daily-report';

/** Regras puras da tela do Diário de Obra (3.4), sem IndexedDB nem rede, testadas em
 * tests/daily-report-model.test.ts. O desenho é o do modo de campo da terminalidade: o dono do rascunho é
 * o aparelho. A tela mostra o que veio do servidor com a fila local aplicada por cima, e a fila sobe
 * quando há sinal. Diferenças para a terminalidade: o rascunho do dia é UMA operação que se reescreve a
 * cada alteração (`save`), e uma recusa de regra não trava as operações que não dependem dela. */

/* ---------- o dia, como veio do servidor ---------- */

/** A última leitura de um dia, guardada no aparelho para abrir sem sinal. */
export interface DiaryDay {
  workId: string;
  date: string;
  today: string;
  canEdit: boolean;
  canAdmin: boolean;
  report: DailyReport | null;
  photos: DailyPhotoView[];
  /** Mão de obra do dia lida do histograma. O diário só mostra (04/12/2026): quem preenche é a lista de presença. */
  crews: DailyCrew[];
  days: DailyDaySummary[];
  support: DailySupport;
  /** O que o dia aproveita dos diários anteriores (14/12/2026). Falta no dia guardado no aparelho antes disso e
   * no dia aberto sem sinal pelo pacote: aí não há "Copiar anterior" e a jornada sugerida é a fixa. */
  previous?: DailyPrevious;
  /** Empresa sem ligação com o Sienge (14/12/2026), como a rota manda (`DailyReportResponse`). Faltam no dia guardado
   * no aparelho antes disso e no dia aberto pelo pacote: falta = não se sabe, e a tela esconde o que depende deles. */
  presence?: DailyPresenceSummary[];
  unlinked?: UnlinkedCompany[];
  sentCrews?: SiengeCrewLine[] | null;
  crewsChangedAt?: string | null;
  savedAt: string;
  /** Montado do pacote de apoio, sem leitura do servidor para esta data (aberto sem sinal). */
  fromPackage?: boolean;
}

/** O que a obra precisa para as listas funcionarem sem sinal em qualquer data: guardado a cada leitura. */
export interface DiaryPackage {
  workId: string;
  canEdit: boolean;
  canAdmin: boolean;
  support: DailySupport;
  days: DailyDaySummary[];
  savedAt: string;
}

type AvailableResponse = Extract<DailyReportResponse, { available: true }>;

export function dayFromResponse(workId: string, response: AvailableResponse, now = new Date()): DiaryDay {
  const { canEdit, canAdmin, today, date, report, photos, crews, days, support, previous } = response;
  const { presence, unlinked, sentCrews, crewsChangedAt } = response;
  return {
    workId,
    date,
    today,
    canEdit,
    canAdmin,
    report,
    photos,
    crews,
    days,
    support,
    previous,
    // Só o que a rota mandou (14/12/2026): servidor antigo não manda, e a falta continua sendo "não se sabe".
    ...(presence !== undefined && { presence }),
    ...(unlinked !== undefined && { unlinked }),
    ...(sentCrews !== undefined && { sentCrews }),
    ...(crewsChangedAt !== undefined && { crewsChangedAt }),
    savedAt: now.toISOString(),
  };
}

/** Junta os resumos de dias: a leitura nova vale para os 60 dias que ela cobre; fora deles fica o que já havia. */
export function mergeDays(existing: readonly DailyDaySummary[], incoming: readonly DailyDaySummary[], date: string): DailyDaySummary[] {
  const from = addDays(date, -59);
  const kept = existing.filter(day => day.date < from || day.date > date);
  return [...kept, ...incoming].sort((a, b) => b.date.localeCompare(a.date));
}

export function packageFromDay(day: DiaryDay, previous: DiaryPackage | null): DiaryPackage {
  return {
    workId: day.workId,
    canEdit: day.canEdit,
    canAdmin: day.canAdmin,
    support: day.support,
    days: mergeDays(previous?.days ?? [], day.days, day.date),
    savedAt: day.savedAt,
  };
}

/** Um dia que o aparelho nunca leu, aberto sem sinal: formulário vazio com as listas do pacote. As sugestões
 * do curto prazo são da semana da última leitura, então não entram; a mão de obra só aparece quando o dia for lido
 * do servidor (vem da lista de presença do Histograma). */
export function dayFromPackage(pkg: DiaryPackage, date: string, today: string): DiaryDay {
  return {
    workId: pkg.workId,
    date,
    today,
    canEdit: pkg.canEdit,
    canAdmin: pkg.canAdmin,
    report: null,
    photos: [],
    crews: [],
    days: pkg.days.filter(day => day.date <= date),
    support: { ...pkg.support, commitments: [] },
    savedAt: pkg.savedAt,
    fromPackage: true,
  };
}

/* ---------- datas ---------- */

/** Data civil de hoje em São Paulo, a mesma que o servidor usa para "não pode estar no futuro". */
export function todayInSaoPaulo(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A data pedida, se for válida e não estiver no futuro; senão, hoje. */
export function clampDate(value: string | null | undefined, today: string): string {
  if (!value || !ISO_DATE.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) return today;
  return value > today ? today : value;
}
export const shiftDate = (date: string, days: number, today: string) => clampDate(addDays(date, days), today);

export interface StripDay {
  date: string;
  weekday: string;
  state: 'none' | 'draft' | 'sent';
  photosPending: number;
  selected: boolean;
}
/** A faixa dos últimos dias: termina em hoje quando a data escolhida cabe nela; senão, alguns dias depois dela. */
export function dayStrip(days: readonly DailyDaySummary[], today: string, date: string, size = 14): StripDay[] {
  const byDate = new Map(days.map(day => [day.date, day]));
  const end = date >= addDays(today, -(size - 1)) ? today : clampDate(addDays(date, 3), today);
  return Array.from({ length: size }, (_, index) => {
    const current = addDays(end, index - (size - 1));
    const summary = byDate.get(current);
    return {
      date: current,
      weekday: weekdayName(current).slice(0, 3),
      state: summary ? summary.status : 'none',
      photosPending: summary?.photosPending ?? 0,
      selected: current === date,
    };
  });
}

/* ---------- rascunho → comando ---------- */

const clampText = (text: string, max: number) => text.trim().slice(0, max);
const roundTo = (value: number, decimals: number) => Math.round(value * 10 ** decimals) / 10 ** decimals;

/** O conteúdo como o servidor aceita: turnos na ordem do dia, linhas em branco de fora, textos aparados.
 * A tela guarda as linhas em branco (a pessoa ainda está digitando); o comando não as leva. */
export function cleanContent(content: DailyContent): DailyContent {
  const rainfall =
    content.rainfall === null || !Number.isFinite(content.rainfall)
      ? null
      : Math.min(Math.max(0, roundTo(content.rainfall, 2)), DAILY_LIMITS.rainfallMax - 0.01);
  return {
    shifts: DAILY_SHIFT_KEYS.flatMap(key => content.shifts.filter(shift => shift.key === key).slice(0, 1)),
    rainfall,
    notes: content.notes.trim().slice(0, DAILY_LIMITS.notes),
    tasks: content.tasks
      .filter(task => task.description.trim())
      .slice(0, DAILY_LIMITS.tasks)
      .map(task => ({
        ...task,
        description: clampText(task.description, DAILY_LIMITS.taskDescription),
        notes: clampText(task.notes, DAILY_LIMITS.taskNotes),
        quantity:
          task.quantity !== null && Number.isFinite(task.quantity) && task.quantity > 0
            ? roundTo(task.quantity, DAILY_LIMITS.quantityDecimals)
            : null,
      })),
    events: content.events
      .filter(event => event.description.trim() && event.typeId >= 1)
      .slice(0, DAILY_LIMITS.events)
      .map(event => ({ ...event, description: clampText(event.description, DAILY_LIMITS.eventDescription) })),
    equipments: content.equipments
      .filter(equipment => equipment.typeId >= 1 && Number.isFinite(equipment.quantity) && equipment.quantity >= 1)
      .slice(0, DAILY_LIMITS.equipments)
      .map(equipment => ({ ...equipment, quantity: Math.min(Math.trunc(equipment.quantity), DAILY_LIMITS.equipmentQuantity) })),
  };
}

/** O que o servidor recusaria no rascunho e a limpeza não resolve: turno com horário incompleto ou com o fim
 * antes do início. Enquanto houver, o rascunho espera no aparelho (a pessoa está no meio da digitação). */
export function draftProblems(content: DailyContent): string[] {
  return content.shifts
    .filter(shift => !isDailyShiftTimeValid(shift))
    .map(shift => `Turno ${DAILY_SHIFT_LABEL[shift.key]}: informe início e fim, com o fim depois do início.`);
}

/** A mão de obra lida do histograma, limpa para os totais e a conferência: só linha completa, e empresa × função
 * repetida vira uma linha. */
export function cleanCrews(crews: readonly DailyCrew[]): DailyCrew[] {
  const merged = new Map<string, DailyCrew>();
  for (const crew of crews) {
    const company = cleanHeadcountName(crew.company);
    const role = cleanHeadcountName(crew.role);
    const quantity = Number.isFinite(crew.quantity) ? Math.min(Math.trunc(crew.quantity), HEADCOUNT_LIMITS.quantity) : 0;
    if (!company || !role || quantity <= 0) continue;
    const key = `${headcountKey(company)}|${headcountKey(role)}`;
    const current = merged.get(key);
    if (current) current.quantity += quantity;
    else merged.set(key, { company, role, quantity });
  }
  return [...merged.values()].slice(0, DAILY_LIMITS.crews);
}

/* ---------- a fila do aparelho ---------- */

/** Comandos que vão como estão. O rascunho e a foto têm operação própria. */
export type DiarySideCommand = Extract<
  DailyReportCommand,
  { type: 'update_photo' | 'delete_photo' | 'link_local' | 'link_company' | 'set_sienge_user' }
>;
export type DiaryOperation =
  /** O rascunho inteiro do dia. Há no máximo uma por diário: cada alteração reescreve a que está na fila. */
  | {
      kind: 'save';
      reportId: string;
      date: string;
      baseVersion: number | null;
      content: DailyContent;
      /* Até 04/12/2026 a operação levava também `crews` (a mão de obra). Uma fila antiga guardada no aparelho ainda
       * pode ter o campo: ele fica de fora do comando (`operationCommand`), e o servidor ignoraria de todo modo. */
    }
  /** Uma foto: os arquivos ficam à parte no aparelho (por `photoId`) e o registro vira `add_photo` ao subir.
   * `uploaded` (22/12/2026): os dois arquivos já estão no servidor, no caminho deste `reportId`; falta só o
   * registro, que espera a descrição. Operação guardada antes disso não tem o campo e sobe o arquivo como sempre. */
  | {
      kind: 'photo';
      reportId: string;
      date: string;
      photoId: string;
      description: string;
      localId: string | null;
      showInReports: boolean;
      uploaded?: boolean;
    }
  | { kind: 'command'; date: string; command: DiarySideCommand };

export interface QueuedOperation {
  id: string;
  workId: string;
  createdAt: string;
  /** Sobe a cada reescrita: se mudou enquanto o envio estava no ar, a operação não sai da fila. */
  rev: number;
  operation: DiaryOperation;
  /** Recusa do servidor na última tentativa. Fica marcada até a pessoa corrigir, tentar de novo ou descartar. */
  error?: string;
  /** A recusa foi um 409: outra pessoa gravou o diário antes. */
  conflict?: boolean;
  /** No conflito (22/12/2026): o diário como este aparelho o tinha lido antes de a pessoa mexer, para "Trazer de
   * volta o que escrevi" saber o que só ela mudou. Falta quando não se sabe (conflito marcado antes desta versão,
   * ou o dia guardado já não era o da versão de base): aí nada volta sozinho, tudo é mostrado para ela decidir. */
  conflictBase?: DailyContent;
  /** No rascunho (23/12/2026): o que este aparelho já mandou desta operação sem ter visto a resposta. Se o sinal cai
   * no meio, a gravação pode ter chegado ao servidor; com isto dá para reconhecer a própria gravação quando o
   * servidor aparece numa versão mais nova, em vez de acusar "outra pessoa gravou antes" (ver `isOwnEarlierSave`). */
  unconfirmed?: DailyContent[];
}

interface NewIds {
  id: string;
  now: string;
}

/** O comando que a operação representa, já limpo como o servidor exige. */
export function operationCommand(workId: string, operation: DiaryOperation): DailyReportCommand {
  if (operation.kind === 'command') return operation.command;
  if (operation.kind === 'photo')
    return {
      type: 'add_photo',
      id: operation.photoId,
      reportId: operation.reportId,
      description: clampText(operation.description, DAILY_LIMITS.photoDescription),
      localId: operation.localId,
      showInReports: operation.showInReports,
    };
  return {
    type: 'save_report',
    workId,
    id: operation.reportId,
    date: operation.date,
    baseVersion: operation.baseVersion,
    content: cleanContent(operation.content),
  };
}

const isSaveOf = (queued: QueuedOperation, reportId: string) => queued.operation.kind === 'save' && queued.operation.reportId === reportId;
const isPhotoOf = (queued: QueuedOperation, photoId: string) => queued.operation.kind === 'photo' && queued.operation.photoId === photoId;

/** Grava o rascunho na fila: reescreve a operação do diário se já existe (e limpa a recusa anterior). */
export function putSave(
  queue: readonly QueuedOperation[],
  workId: string,
  operation: Extract<DiaryOperation, { kind: 'save' }>,
  ids: NewIds,
): QueuedOperation[] {
  if (queue.some(queued => isSaveOf(queued, operation.reportId)))
    return queue.map(queued => {
      if (!isSaveOf(queued, operation.reportId)) return queued;
      // O que foi mandado sem resposta só vale enquanto o rascunho se apoia na mesma versão (23/12/2026).
      const unconfirmed =
        queued.unconfirmed && queued.operation.kind === 'save' && queued.operation.baseVersion === operation.baseVersion
          ? { unconfirmed: queued.unconfirmed }
          : {};
      return { id: queued.id, workId: queued.workId, createdAt: queued.createdAt, rev: queued.rev + 1, operation, ...unconfirmed };
    });
  return [...queue, { id: ids.id, workId, createdAt: ids.now, rev: 0, operation }];
}

export function putPhoto(
  queue: readonly QueuedOperation[],
  workId: string,
  operation: Extract<DiaryOperation, { kind: 'photo' }>,
  ids: NewIds,
): QueuedOperation[] {
  return [...queue, { id: ids.id, workId, createdAt: ids.now, rev: 0, operation }];
}

const commandKey = (command: DiarySideCommand): string => {
  switch (command.type) {
    case 'update_photo':
    case 'delete_photo':
      return `${command.type}:${command.id}`;
    case 'link_local':
      return `link_local:${command.workId}:${command.localId}`;
    case 'link_company':
      return `link_company:${headcountKey(command.company)}`;
    case 'set_sienge_user':
      return 'set_sienge_user';
  }
};

/** Põe um comando na fila. Um comando igual ainda não enviado (mesma foto, mesmo local, mesma empresa) é reescrito. */
export function putCommand(
  queue: readonly QueuedOperation[],
  workId: string,
  date: string,
  command: DiarySideCommand,
  ids: NewIds,
): QueuedOperation[] {
  const key = commandKey(command);
  const same = (queued: QueuedOperation) =>
    queued.workId === workId && queued.operation.kind === 'command' && commandKey(queued.operation.command) === key;
  if (queue.some(same))
    return queue.map(queued =>
      same(queued)
        ? { id: queued.id, workId, createdAt: queued.createdAt, rev: queued.rev + 1, operation: { kind: 'command', date, command } }
        : queued,
    );
  return [...queue, { id: ids.id, workId, createdAt: ids.now, rev: 0, operation: { kind: 'command', date, command } }];
}

export interface PhotoFields {
  description: string;
  localId: string | null;
  showInReports: boolean;
}

/** Altera descrição, local ou a marca do relatório de uma foto: na própria operação se a foto ainda está no
 * aparelho; por `update_photo` se já subiu. */
export function editPhoto(
  queue: readonly QueuedOperation[],
  workId: string,
  date: string,
  photoId: string,
  fields: PhotoFields,
  ids: NewIds,
): QueuedOperation[] {
  if (queue.some(queued => isPhotoOf(queued, photoId)))
    return queue.map(queued =>
      isPhotoOf(queued, photoId)
        ? {
            id: queued.id,
            workId: queued.workId,
            createdAt: queued.createdAt,
            rev: queued.rev + 1,
            operation: { ...(queued.operation as Extract<DiaryOperation, { kind: 'photo' }>), ...fields },
          }
        : queued,
    );
  return putCommand(queue, workId, date, { type: 'update_photo', id: photoId, ...fields }, ids);
}

/** Tira uma foto: a que ainda não subiu só sai da fila; a que já subiu ganha um `delete_photo`. */
export function removePhoto(
  queue: readonly QueuedOperation[],
  workId: string,
  date: string,
  photoId: string,
  ids: NewIds,
): QueuedOperation[] {
  if (queue.some(queued => isPhotoOf(queued, photoId))) return queue.filter(queued => !isPhotoOf(queued, photoId));
  const withoutEdits = queue.filter(
    queued =>
      !(queued.operation.kind === 'command' && queued.operation.command.type === 'update_photo' && queued.operation.command.id === photoId),
  );
  return putCommand(withoutEdits, workId, date, { type: 'delete_photo', id: photoId }, ids);
}

/** O local com que a foto nova nasce (22/12/2026): o da foto anterior, que é a última da lista. No canteiro as fotos
 * saem em sequência do mesmo lugar, e escolher o local uma a uma era o que mais tomava tempo. A pessoa troca se
 * quiser. Local que saiu do cadastro da obra não se herda (o servidor recusaria a foto). */
export function inheritedPhotoLocal(
  photos: readonly Pick<DailyPhoto, 'localId'>[],
  locals: readonly Pick<DailyLocal, 'id'>[],
): string | null {
  const last = photos[photos.length - 1]?.localId ?? null;
  return last !== null && locals.some(local => local.id === last) ? last : null;
}

/** As fotos sem local que ainda aceitam um: a que já foi ao Sienge não muda mais. */
export const photosWithoutLocal = <T extends Pick<DailyPhoto, 'localId' | 'siengeStatus'>>(photos: readonly T[]): T[] =>
  photos.filter(photo => photo.localId === null && photo.siengeStatus !== 'sent');

/** "Aplicar este local às fotos sem local" (22/12/2026): o que mudar em cada foto. Só as sem local; a que já tem
 * fica como a pessoa escolheu. Foto que ganha local entra marcada no Relatório Fotográfico, a regra de 14/12/2026. */
export function applyLocalToPhotos<T extends Pick<DailyPhoto, 'description' | 'localId' | 'siengeStatus'>>(
  photos: readonly T[],
  localId: string,
): { photo: T; fields: PhotoFields }[] {
  return photosWithoutLocal(photos).map(photo => ({ photo, fields: { description: photo.description, localId, showInReports: true } }));
}

/** Foto sem descrição: o REGISTRO espera no aparelho (o Sienge exige a descrição, e o servidor recusaria). Desde
 * 22/12/2026 o ARQUIVO não espera: sobe assim que há sinal (`uploadable`). */
export const isHeldPhoto = (operation: DiaryOperation) => operation.kind === 'photo' && !operation.description.trim();
/** Rascunho com turno incompleto também espera (ver `draftProblems`). */
export const isHeldSave = (operation: DiaryOperation) => operation.kind === 'save' && draftProblems(operation.content).length > 0;

/** O que dá para tentar enviar agora, na ordem da fila. Ficam de fora: o que tem recusa marcada, o rascunho com
 * turno incompleto, a foto sem descrição e a foto de um diário cujo rascunho foi recusado (ela depende dele). O resto segue. */
export function sendable(queue: readonly QueuedOperation[]): QueuedOperation[] {
  const blockedReports = new Set<string>();
  const out: QueuedOperation[] = [];
  for (const queued of queue) {
    const { operation } = queued;
    if (operation.kind === 'save') {
      // Diário que ainda não existe no servidor e não pode ir agora: as fotos dele esperam junto.
      if (queued.error || isHeldSave(operation)) {
        if (queued.error || operation.baseVersion === null) blockedReports.add(operation.reportId);
      } else out.push(queued);
    } else if (queued.error) continue;
    else if (operation.kind === 'photo') {
      if (!blockedReports.has(operation.reportId) && !isHeldPhoto(operation)) out.push(queued);
    } else out.push(queued);
  }
  return out;
}

/** As fotos cujo ARQUIVO pode subir já, antes da descrição (22/12/2026): a foto tirada no canteiro fica segura no
 * servidor sem esperar a pessoa digitar. Só as que `sendable` deixa de fora por falta de descrição: as outras sobem
 * arquivo e registro juntos, como sempre. Ficam de fora a que tem recusa marcada, a que já subiu e a de um diário que
 * ainda não existe no servidor (rascunho novo na fila: a rota do arquivo exige o diário gravado). */
export function uploadable(queue: readonly QueuedOperation[]): QueuedOperation[] {
  const missingReports = new Set<string>();
  const out: QueuedOperation[] = [];
  for (const queued of queue) {
    const { operation } = queued;
    if (operation.kind === 'save') {
      if (operation.baseVersion === null) missingReports.add(operation.reportId);
    } else if (
      operation.kind === 'photo' &&
      !queued.error &&
      !operation.uploaded &&
      isHeldPhoto(operation) &&
      !missingReports.has(operation.reportId)
    )
      out.push(queued);
  }
  return out;
}

/** Marca (ou desmarca) que o arquivo da foto está no servidor. Não sobe `rev`: a pessoa não mudou nada, e uma
 * resposta que estava no ar continua valendo. Só vale se a foto ainda é do mesmo diário (o caminho do arquivo leva o
 * id do diário). Desmarcar é para quando o servidor diz que o arquivo não chegou: a próxima tentativa sobe de novo. */
export function markUploaded(queue: readonly QueuedOperation[], id: string, reportId: string, uploaded: boolean): QueuedOperation[] {
  return queue.map(queued => {
    const { operation } = queued;
    if (queued.id !== id || operation.kind !== 'photo' || operation.reportId !== reportId) return queued;
    if ((operation.uploaded === true) === uploaded) return queued;
    const { uploaded: _previous, ...rest } = operation;
    void _previous;
    return { ...queued, operation: uploaded ? { ...rest, uploaded: true } : rest };
  });
}

/** Depois de um envio aceito. Se a operação não mudou no meio do caminho, sai da fila. Se mudou: o rascunho
 * fica, com a versão nova como base; a foto vira um `update_photo` com o que a pessoa digitou depois; o
 * comando fica para ir de novo. Foto tirada da fila enquanto subia ganha um `delete_photo`. */
export function settle(
  queue: readonly QueuedOperation[],
  sent: QueuedOperation,
  result: DailyCommandResult,
  ids: NewIds,
): QueuedOperation[] {
  const current = queue.find(queued => queued.id === sent.id);
  if (!current) {
    if (sent.operation.kind !== 'photo') return [...queue];
    return putCommand(queue, sent.workId, sent.operation.date, { type: 'delete_photo', id: sent.operation.photoId }, ids);
  }
  if (current.rev === sent.rev) return queue.filter(queued => queued.id !== sent.id);
  return queue.map(queued => {
    if (queued.id !== sent.id) return queued;
    const { operation } = queued;
    if (operation.kind === 'save') {
      // O servidor respondeu: o que estava sem resposta deixa de importar.
      const { unconfirmed: _answered, ...kept } = queued;
      return { ...kept, operation: { ...operation, baseVersion: result.report?.version ?? operation.baseVersion } };
    }
    if (operation.kind === 'photo') {
      const { photoId, description, localId, showInReports, date } = operation;
      return {
        ...queued,
        operation: { kind: 'command', date, command: { type: 'update_photo', id: photoId, description, localId, showInReports } },
      };
    }
    return queued;
  });
}

/** Marca a recusa do servidor. Se a pessoa já reescreveu a operação, a recusa era da versão antiga e não fica.
 * No conflito, `conflictBase` guarda o diário como o aparelho o tinha lido (ver `conflictBaseOf`). */
export function markError(
  queue: readonly QueuedOperation[],
  sent: QueuedOperation,
  error: string,
  conflict = false,
  conflictBase: DailyContent | null = null,
): QueuedOperation[] {
  return queue.map(queued =>
    queued.id === sent.id && queued.rev === sent.rev
      ? { ...queued, error, ...(conflict ? { conflict, ...(conflictBase ? { conflictBase } : {}) } : {}) }
      : queued,
  );
}

/** "Tentar de novo" numa operação recusada. */
export function retryOperation(queue: readonly QueuedOperation[], id: string): QueuedOperation[] {
  return queue.map(queued =>
    queued.id === id
      ? { id: queued.id, workId: queued.workId, createdAt: queued.createdAt, rev: queued.rev + 1, operation: queued.operation }
      : queued,
  );
}

/** Descarta uma operação. Com o rascunho de um diário que ainda não existe no servidor saem as fotos dele. */
export function discardOperation(queue: readonly QueuedOperation[], id: string): QueuedOperation[] {
  const target = queue.find(queued => queued.id === id);
  if (!target) return [...queue];
  const { operation } = target;
  const orphans = operation.kind === 'save' && operation.baseVersion === null ? operation.reportId : null;
  return queue.filter(
    queued => queued.id !== id && !(orphans && queued.operation.kind === 'photo' && queued.operation.reportId === orphans),
  );
}

/** Conflito resolvido com "Recarregar": o rascunho local sai, e as fotos que esperavam por ele passam para o
 * diário que está no servidor (quando outra pessoa criou o do dia com outro id). */
export function resolveConflict(queue: readonly QueuedOperation[], reportId: string, serverReportId: string | null): QueuedOperation[] {
  return queue
    .filter(queued => !isSaveOf(queued, reportId))
    .map(queued => {
      const { operation } = queued;
      if (!serverReportId || operation.kind !== 'photo' || operation.reportId !== reportId) return queued;
      // Diário de outro id: o caminho do arquivo muda junto, então o que já tinha subido não vale para o novo.
      const { uploaded, ...rest } = operation;
      const kept = serverReportId === reportId && uploaded ? { uploaded } : {};
      return { ...queued, rev: queued.rev + 1, operation: { ...rest, ...kept, reportId: serverReportId } };
    });
}

/** Recusa do rascunho que significa "outra pessoa gravou antes". A gravação responde 409 quando perde a corrida
 * no banco, mas a regra do servidor (`planDailyReportCommand`) recusa antes, com 400, a versão defasada e o dia
 * que já ganhou um diário de outra pessoa. As três pedem o mesmo da tela: travar o formulário e oferecer
 * "Recarregar". Sem isto a recusa ficava na fila para sempre ("Tentar de novo" repetia a mesma versão) e a
 * alteração seguinte gravava por cima do que a outra pessoa fez. */
export const isStaleDraftRefusal = (message: string) => /outra pessoa gravou este diário antes|este dia já tem um diário/i.test(message);

/** Recusa que significa "isso já foi gravado": a tentativa anterior subiu e a resposta se perdeu. */
export const alreadyApplied = (message: string) => /já foi (registrada|anexada)/i.test(message);

const stable = (value: unknown): string =>
  JSON.stringify(value, (_key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : item,
  );
/** Diante de um 409: o que está no servidor já é o que este rascunho ia gravar? Então a gravação anterior
 * chegou e só a resposta se perdeu (sinal caiu no meio), e não há conflito a mostrar. */
export function sameAsServer(operation: Extract<DiaryOperation, { kind: 'save' }>, report: DailyReport | null): boolean {
  if (!report || report.id !== operation.reportId) return false;
  return stable(cleanContent(operation.content)) === stable(dailyContentOf(report));
}

/** Quantos envios sem resposta o rascunho lembra. Cada um é o diário inteiro, e o que importa é o mais recente. */
const UNCONFIRMED_KEPT = 3;

/** Antes de mandar o rascunho: guarda o que vai ser mandado (23/12/2026). Se a resposta não chegar (o sinal caiu, o
 * prazo estourou, a aba fechou), fica registrado que este conteúdo pode estar no servidor. Não sobe o `rev`: a
 * operação é a mesma. */
export function markUnconfirmed(queue: readonly QueuedOperation[], sent: QueuedOperation): QueuedOperation[] {
  if (sent.operation.kind !== 'save') return [...queue];
  const content = cleanContent(sent.operation.content);
  const text = stable(content);
  return queue.map(queued => {
    if (queued.id !== sent.id || queued.operation.kind !== 'save') return queued;
    const others = (queued.unconfirmed ?? []).filter(item => stable(item) !== text);
    return { ...queued, unconfirmed: [...others, content].slice(-UNCONFIRMED_KEPT) };
  });
}

/** O que está no servidor é, sem tirar nem pôr, algo que este aparelho mandou deste rascunho e não viu a resposta?
 * Então a versão nova do servidor é a gravação da própria pessoa, e o que ela escreveu depois pode ir por cima: no
 * servidor não há nada que ela não tivesse na tela. Qualquer diferença (outra pessoa mexeu) e a resposta é não. */
export function isOwnEarlierSave(queued: QueuedOperation | undefined, report: DailyReport | null | undefined): boolean {
  if (!queued?.unconfirmed || !report || queued.operation.kind !== 'save' || queued.operation.reportId !== report.id) return false;
  const server = stable(dailyContentOf(report));
  return queued.unconfirmed.some(item => stable(item) === server);
}

/** O rascunho passa a se apoiar na versão que o servidor tem, e o que vai ser mandado de novo (`sent`) fica como o
 * único envio sem resposta. Não sobe o `rev`. Só para depois de `isOwnEarlierSave`. */
export function rebaseSave(queue: readonly QueuedOperation[], sent: QueuedOperation, version: number): QueuedOperation[] {
  if (sent.operation.kind !== 'save') return [...queue];
  const content = cleanContent(sent.operation.content);
  return queue.map(queued =>
    queued.id === sent.id && queued.operation.kind === 'save'
      ? { ...queued, operation: { ...queued.operation, baseVersion: version }, unconfirmed: [content] }
      : queued,
  );
}

/** A versão em que o rascunho se apoia quando a pessoa altera o dia (23/12/2026). Sem rascunho na fila, é a do dia
 * guardado, como sempre. Com rascunho na fila apoiado em OUTRA versão, a do rascunho fica: o dia guardado andou por uma
 * leitura do servidor, e o que a pessoa tem na tela ainda é o de antes. Até aqui a alteração seguinte passava a se
 * apoiar na versão nova e gravava por cima do que a outra pessoa tinha feito, sem conflito; agora o servidor recusa e a
 * tela oferece "Trazer de volta o que escrevi".
 * A exceção evita o conflito falso: se o que está no servidor já é o que o rascunho da fila ia gravar, ou o que este
 * aparelho já tinha mandado dele (a gravação chegou e a resposta se perdeu, ou a resposta acabou de chegar e a fila
 * ainda não foi acertada), nada de ninguém se perde, e o rascunho passa para a versão nova. No caso comum (uma pessoa digitando com o envio no ar) as duas versões
 * são iguais, ou `settle` acerta a base logo em seguida com a versão que o servidor devolveu. */
export function draftBaseVersion(
  queue: readonly QueuedOperation[],
  workId: string,
  reportId: string,
  report: DailyReport | null | undefined,
): number | null {
  const dayVersion = report?.version ?? null;
  const pending = queue.find(queued => queued.workId === workId && isSaveOf(queued, reportId));
  if (!pending || pending.operation.kind !== 'save' || pending.operation.baseVersion === dayVersion) return dayVersion;
  const own = sameAsServer(pending.operation, report ?? null) || isOwnEarlierSave(pending, report);
  return own ? dayVersion : pending.operation.baseVersion;
}

/* ---------- conflito: trazer de volta o que a pessoa escreveu (22/12/2026) ---------- */

/* Até 22/12/2026 o conflito (outra pessoa, ou outra aba, gravou o diário antes) só oferecia "Recarregar e descartar
 * as minhas alterações": quem tinha digitado as observações do dia perdia tudo. Agora há "Trazer de volta o que
 * escrevi". A regra, pura e testada em tests/diary-photo-conflict.test.ts:
 * - compara ponto a ponto (cada turno, o pluviométrico, as observações, cada atividade, equipamento e ocorrência) o
 *   que a pessoa tinha (`mine`), o que está gravado agora (`current`) e o diário como o aparelho o tinha lido antes de
 *   ela mexer (`base`);
 * - volta sozinho só o ponto que SÓ ela mudou (o gravado ainda é o da base): reaplicar não apaga nada de ninguém;
 * - onde as duas pessoas mexeram, fica o que está gravado e o dela é mostrado ao lado, para ela decidir;
 * - exclusão nunca volta sozinha, e sem a base nada volta sozinho: tudo é mostrado. */

export interface ConflictItem {
  /** `rainfall`, `notes`, `shift:<turno>`, `task:<id>`, `equipment:<id>` ou `event:<id>`. */
  key: string;
  /** "Observações", "Turno Manhã", "Atividade"... */
  label: string;
  /** O que a pessoa tinha, em texto para ler e copiar. Vazio quando ela tinha tirado (`kind` = `remove`). */
  mine: string;
  /** O que está no diário agora; vazio quando não há. */
  current: string;
  /** `remove`: a pessoa tinha excluído a linha, desligado o turno ou apagado o texto. */
  kind: 'set' | 'remove';
  /** Só a pessoa mexeu neste ponto: pode voltar sozinho. */
  safe: boolean;
  /** Não dá para trazer (a lista do diário já está no limite): o motivo. */
  blocked?: string;
  /** O diário com este ponto como a pessoa tinha. */
  apply: (content: DailyContent) => DailyContent;
  /** Só nas observações em que os dois escreveram: o texto gravado com o dela embaixo. */
  join?: (content: DailyContent) => DailyContent;
}

const sameValue = (a: unknown, b: unknown) => (a === undefined || b === undefined ? a === b : stable(a) === stable(b));

/** O que fazer com um ponto do diário, ou nulo quando não há o que mostrar. `blank` = a pessoa deixou o ponto vazio. */
function conflictSlot(
  mine: unknown,
  current: unknown,
  base: unknown,
  baseKnown: boolean,
  blank: boolean,
): Pick<ConflictItem, 'kind' | 'safe'> | null {
  if (sameValue(mine, current)) return null;
  // Sem a base não dá para saber se o vazio é exclusão dela ou novidade da outra pessoa: não se propõe apagar no chute.
  if (!baseKnown) return blank ? null : { kind: 'set', safe: false };
  // Ela não mexeu neste ponto: a diferença é da outra pessoa, e fica.
  if (sameValue(mine, base)) return null;
  if (blank) return { kind: 'remove', safe: false };
  return { kind: 'set', safe: sameValue(current, base) };
}

const decimalText = (value: number) => String(value).replace('.', ',');
const shiftText = (shift: DailyShift | undefined) =>
  shift ? `${shift.startTime || '--:--'} às ${shift.finishTime || '--:--'}, ${DAILY_WEATHER_LABEL[shift.weather]}` : '';
const rainfallText = (value: number | null) => (value === null ? '' : `${decimalText(value)} mm`);
const taskText = (task: DailyTask | undefined, locals: readonly DailyLocal[]) =>
  task
    ? [
        task.description,
        task.quantity === null ? '' : `${decimalText(task.quantity)}${task.unit ? ` ${task.unit}` : ''}`,
        locals.find(local => local.id === task.localId)?.name ?? '',
        task.notes,
      ]
        .filter(Boolean)
        .join(' · ')
    : '';
const eventText = (event: DailyEvent | undefined) => (event ? [event.typeLabel, event.description].filter(Boolean).join(': ') : '');
const equipmentText = (equipment: DailyEquipment | undefined) =>
  equipment ? `${equipment.typeLabel} × ${equipment.quantity} (${DAILY_EQUIPMENT_STATUS_LABEL[equipment.status]})` : '';

type ListKey = 'tasks' | 'equipments' | 'events';
const LIST_OF: Record<ListKey, { prefix: string; label: string; many: string; limit: number }> = {
  tasks: { prefix: 'task', label: 'Atividade', many: 'atividades', limit: DAILY_LIMITS.tasks },
  equipments: { prefix: 'equipment', label: 'Equipamento', many: 'equipamentos', limit: DAILY_LIMITS.equipments },
  events: { prefix: 'event', label: 'Ocorrência', many: 'ocorrências', limit: DAILY_LIMITS.events },
};

function listConflicts<K extends ListKey>(
  list: K,
  mine: DailyContent,
  current: DailyContent,
  base: DailyContent | null,
  text: (item: DailyContent[K][number] | undefined) => string,
): ConflictItem[] {
  type Item = DailyContent[K][number];
  const { prefix, label, many, limit } = LIST_OF[list];
  const byId = (content: DailyContent | null) =>
    new Map<string, Item>((content?.[list] ?? []).map(item => [item.id, item] as [string, Item]));
  const [mineById, currentById, baseById] = [byId(mine), byId(current), byId(base)];
  // Na ordem em que a pessoa tinha; depois, as que ela tinha excluído.
  const ids = [...new Set([...mineById.keys(), ...currentById.keys()])];
  const out: ConflictItem[] = [];
  for (const id of ids) {
    const [own, now] = [mineById.get(id), currentById.get(id)];
    const slot = conflictSlot(own, now, baseById.get(id), base !== null, own === undefined);
    if (!slot) continue;
    const rows = (content: DailyContent) => content[list] as Item[];
    const full = (content: DailyContent) =>
      own !== undefined && !rows(content).some(item => item.id === id) && rows(content).length >= limit;
    // A mesma atividade do curto prazo trazida pelas duas pessoas (ids diferentes): não entra sozinha, para não dobrar.
    const twin =
      list === 'tasks' &&
      own !== undefined &&
      now === undefined &&
      (own as DailyTask).commitmentId !== null &&
      current.tasks.some(task => task.commitmentId === (own as DailyTask).commitmentId);
    out.push({
      key: `${prefix}:${id}`,
      label,
      mine: text(own),
      current: text(now),
      ...slot,
      safe: slot.safe && !twin,
      ...(full(current) && { blocked: `O diário já tem ${limit} ${many}, que é o limite.` }),
      apply: content => {
        if (own === undefined) return { ...content, [list]: rows(content).filter(item => item.id !== id) };
        // Lista no limite: nada muda (o comando cortaria a linha em silêncio), e o ponto continua mostrado.
        if (full(content)) return content;
        const exists = rows(content).some(item => item.id === id);
        return { ...content, [list]: exists ? rows(content).map(item => (item.id === id ? own : item)) : [...rows(content), own] };
      },
    });
  }
  return out;
}

/** As diferenças entre o que a pessoa tinha (`mine`) e o diário de agora (`current`) que são dela, na ordem da tela.
 * `base` nulo = não se sabe o que ela tinha lido. Linha em branco (ainda sem descrição) não conta. */
export function conflictDiff(
  mineRaw: DailyContent,
  currentRaw: DailyContent,
  baseRaw: DailyContent | null,
  locals: readonly DailyLocal[] = [],
): ConflictItem[] {
  const mine = cleanContent(mineRaw);
  const current = cleanContent(currentRaw);
  const base = baseRaw ? cleanContent(baseRaw) : null;
  const known = base !== null;
  const out: ConflictItem[] = [];

  for (const key of DAILY_SHIFT_KEYS) {
    const of = (content: DailyContent | null) => content?.shifts.find(shift => shift.key === key);
    const own = of(mine);
    const slot = conflictSlot(own, of(current), of(base), known, own === undefined);
    if (slot)
      out.push({
        key: `shift:${key}`,
        label: `Turno ${DAILY_SHIFT_LABEL[key]}`,
        mine: shiftText(own),
        current: shiftText(of(current)),
        ...slot,
        apply: content => ({ ...content, shifts: [...content.shifts.filter(shift => shift.key !== key), ...(own ? [own] : [])] }),
      });
  }

  const rainfall = conflictSlot(mine.rainfall, current.rainfall, base?.rainfall, known, mine.rainfall === null);
  if (rainfall)
    out.push({
      key: 'rainfall',
      label: 'Índice pluviométrico',
      mine: rainfallText(mine.rainfall),
      current: rainfallText(current.rainfall),
      ...rainfall,
      apply: content => ({ ...content, rainfall: mine.rainfall }),
    });

  out.push(
    ...listConflicts('tasks', mine, current, base, item => taskText(item, locals)),
    ...listConflicts('equipments', mine, current, base, equipmentText),
    ...listConflicts('events', mine, current, base, eventText),
  );

  const notes = conflictSlot(mine.notes, current.notes, base?.notes, known, mine.notes === '');
  if (notes) {
    const joined = `${current.notes}\n${mine.notes}`;
    const canJoin = notes.kind === 'set' && !notes.safe && current.notes !== '' && joined.length <= DAILY_LIMITS.notes;
    out.push({
      key: 'notes',
      label: 'Observações',
      mine: mine.notes,
      current: current.notes,
      ...notes,
      apply: content => ({ ...content, notes: mine.notes }),
      ...(canJoin && { join: (content: DailyContent) => ({ ...content, notes: joined }) }),
    });
  }
  return out;
}

export interface ConflictMerge {
  /** O diário gravado com o que voltou sozinho por cima. */
  content: DailyContent;
  applied: ConflictItem[];
  /** O que fica para a pessoa decidir. */
  pending: ConflictItem[];
}

/** "Trazer de volta o que escrevi": sobre o diário gravado (`theirs`), reaplica só o que apenas a pessoa mudou. O resto
 * fica em `pending`, sem tocar no que a outra pessoa gravou. `locked` (diário já enviado ao Sienge, ou perfil que não
 * grava): nada é reaplicado, e tudo fica para consulta. */
export function mergeConflict(
  base: DailyContent | null,
  mine: DailyContent,
  theirs: DailyContent,
  locals: readonly DailyLocal[] = [],
  locked = false,
): ConflictMerge {
  let content = theirs;
  const applied: ConflictItem[] = [];
  const pending: ConflictItem[] = [];
  for (const item of conflictDiff(mine, theirs, base, locals)) {
    const next = !locked && item.safe ? item.apply(content) : content;
    // `apply` devolve o mesmo objeto quando a lista está no limite: o ponto não entrou e fica mostrado.
    if (next === content) pending.push(item);
    else {
      content = next;
      applied.push(item);
    }
  }
  return { content, applied, pending };
}

/** "Turno Manhã, 2 atividades e Observações": o resumo do que voltou, para o aviso. */
export function conflictSummary(items: readonly Pick<ConflictItem, 'key' | 'label'>[]): string {
  const parts: string[] = [];
  const lists = new Map<string, number>();
  for (const item of items) {
    const prefix = item.key.split(':')[0];
    const list = Object.values(LIST_OF).find(entry => entry.prefix === prefix);
    if (!list) parts.push(item.label);
    else {
      if (!lists.has(prefix)) parts.push(prefix);
      lists.set(prefix, (lists.get(prefix) ?? 0) + 1);
    }
  }
  return joinNames(
    parts.map(part => {
      const list = Object.values(LIST_OF).find(entry => entry.prefix === part);
      const count = lists.get(part) ?? 0;
      return list ? `${count} ${count === 1 ? list.label.toLowerCase() : list.many}` : part;
    }),
  );
}

/** O diário como o aparelho o tinha lido quando a pessoa mexeu: a base da comparação do conflito. Lido ANTES de
 * recarregar o dia. Nulo quando o dia guardado não é o da versão em que o rascunho se apoia (aí não se sabe). Para o
 * diário que ainda não existia (`baseVersion` nulo), a base é o formulário em branco que a tela mostrou. */
export function conflictBaseOf(
  day: Pick<DiaryDay, 'report' | 'previous'> | null | undefined,
  operation: Extract<DiaryOperation, { kind: 'save' }>,
): DailyContent | null {
  if (!day) return null;
  if (operation.baseVersion === null) return day.report === null ? emptyDailyContent(day.previous?.shiftTimes) : null;
  const { report } = day;
  return report && report.id === operation.reportId && report.version === operation.baseVersion ? dailyContentOf(report) : null;
}

/** A versão da pessoa guardada depois de "Trazer de volta o que escrevi", enquanto houver ponto esperando a decisão
 * dela. Fica no aparelho (IndexedDB), fora da fila: nada daqui sobe sozinho. */
export interface RecoveredDraft {
  id: string;
  workId: string;
  date: string;
  mine: DailyContent;
  base: DailyContent | null;
  /** `ConflictItem.key` dos pontos que ainda esperam a decisão. */
  pending: string[];
  savedAt: string;
}

/** Os pontos de uma versão guardada que ainda diferem do formulário e esperam a decisão. O que a pessoa já resolveu
 * (ou redigitou igual) sai sozinho. */
export const recoveredItems = (draft: RecoveredDraft, current: DailyContent, locals: readonly DailyLocal[] = []): ConflictItem[] =>
  conflictDiff(draft.mine, current, draft.base, locals).filter(item => draft.pending.includes(item.key));

/* ---------- o servidor com a fila por cima ---------- */

export interface DiaryPhoto extends DailyPhotoView {
  /** Ainda só no aparelho (não subiu). */
  local: boolean;
  /** No aparelho, esperando a descrição. */
  held: boolean;
  /** Ainda sem registro, mas o arquivo já está no servidor (22/12/2026). */
  uploaded?: boolean;
  /** Recusa do servidor ao subir ou alterar esta foto, e a operação que a carrega. */
  queueError?: string;
  queueId?: string;
}

export interface DiaryView {
  reportId: string;
  /** O diário já existe no servidor. */
  exists: boolean;
  status: 'draft' | 'sent';
  siengeId: number | null;
  lastError: string;
  baseVersion: number | null;
  content: DailyContent;
  /** A mão de obra do dia como o histograma tem (o diário não altera). */
  crews: DailyCrew[];
  photos: DiaryPhoto[];
  support: DailySupport;
  /** Operações deste dia ainda no aparelho. */
  pending: number;
  /** As que o servidor recusou (fora o conflito, que tem tratamento próprio). */
  failed: QueuedOperation[];
  conflict: QueuedOperation | null;
}

const summarize = (day: DiaryDay): DailyDaySummary | null =>
  day.report
    ? {
        date: day.date,
        status: day.report.status,
        siengeId: day.report.siengeId,
        photos: day.photos.length,
        photosPending: day.photos.filter(photo => photo.siengeStatus !== 'sent').length,
      }
    : null;

/** Aplica a resposta de um comando (ou de um envio) sobre o dia guardado, sem reler o servidor. */
export function applyResult(day: DiaryDay, result: DailyCommandResult & { photos?: DailyPhotoView[] }): DiaryDay {
  const next: DiaryDay = { ...day, fromPackage: undefined };
  if (result.report !== undefined) next.report = result.report;
  // Envio novo (ou reabertura): a mão de obra do envio guardada era a do envio anterior. Até a próxima leitura, não se
  // sabe (14/12/2026, regra 13).
  if (result.report !== undefined && (result.report?.sentAt ?? null) !== (day.report?.sentAt ?? null) && 'sentCrews' in next)
    delete next.sentCrews;
  if (result.deletedReportId && day.report?.id === result.deletedReportId) {
    next.report = null;
    next.photos = [];
  }
  if (result.photos) next.photos = result.photos;
  const { photo } = result;
  if (photo)
    next.photos = next.photos.some(item => item.id === photo.id)
      ? next.photos.map(item => (item.id === photo.id ? photo : item))
      : [...next.photos, photo];
  if (result.deletedPhotoId) next.photos = next.photos.filter(item => item.id !== result.deletedPhotoId);
  if (result.crews) next.crews = result.crews;
  if (result.locals || result.companyLinks || result.siengeUserCode !== undefined)
    next.support = {
      ...day.support,
      locals: result.locals ?? day.support.locals,
      companyLinks: result.companyLinks ?? day.support.companyLinks,
      siengeUserCode: result.siengeUserCode ?? day.support.siengeUserCode,
    };
  const summary = summarize(next);
  next.days = [...day.days.filter(item => item.date !== day.date), ...(summary ? [summary] : [])].sort((a, b) =>
    b.date.localeCompare(a.date),
  );
  return next;
}

/** O dia do servidor com a fila deste aparelho aplicada por cima, na ordem em que foi lançada. `freshId` é o
 * id que o diário terá se ainda não existe nem no servidor nem na fila. */
export function localDay(day: DiaryDay, queue: readonly QueuedOperation[], freshId: string): DiaryView {
  const own = queue.filter(queued => queued.workId === day.workId);
  // Dia sem diário: a jornada sugerida é a do último diário da obra (14/12/2026).
  let content = day.report ? dailyContentOf(day.report) : emptyDailyContent(day.previous?.shiftTimes);
  let reportId = day.report?.id ?? freshId;
  let baseVersion = day.report?.version ?? null;
  let photos: DiaryPhoto[] = day.photos.map(photo => ({ ...photo, local: false, held: false }));
  let support = day.support;
  let pending = 0;
  const failed: QueuedOperation[] = [];
  let conflict: QueuedOperation | null = null;

  for (const queued of own) {
    const { operation } = queued;
    // As ligações com o Sienge valem para a obra, seja qual for o dia em que foram feitas.
    if (operation.kind === 'command' && operation.command.type !== 'update_photo' && operation.command.type !== 'delete_photo') {
      const { command } = operation;
      if (command.type === 'set_sienge_user') support = { ...support, siengeUserCode: command.code };
      else if (command.type === 'link_local')
        support = {
          ...support,
          locals: support.locals.map(local => (local.id === command.localId ? { ...local, siengeSiteId: command.siengeSiteId } : local)),
        };
      else {
        const companyKey = headcountKey(command.company);
        const others = support.companyLinks.filter(link => link.companyKey !== companyKey);
        support = {
          ...support,
          companyLinks:
            command.crewTypeId === null ? others : [...others, { companyKey, company: command.company, crewTypeId: command.crewTypeId }],
        };
      }
      pending++;
      if (queued.error) failed.push(queued);
      continue;
    }
    if (operation.date !== day.date) continue;
    pending++;
    if (queued.conflict) conflict = queued;
    else if (queued.error && operation.kind === 'save') failed.push(queued);
    if (operation.kind === 'save') {
      // Rascunho de outro diário do mesmo dia (o do servidor foi criado por outra pessoa): só o conflito aparece.
      if (day.report && day.report.id !== operation.reportId) continue;
      reportId = operation.reportId;
      baseVersion = operation.baseVersion;
      content = operation.content;
    } else if (operation.kind === 'photo') {
      if (!day.report) reportId = operation.reportId;
      photos = [
        ...photos.filter(photo => photo.id !== operation.photoId),
        {
          id: operation.photoId,
          reportId: operation.reportId,
          workId: day.workId,
          ...dailyPhotoPaths(day.workId, operation.reportId, operation.photoId),
          description: operation.description,
          localId: operation.localId,
          showInReports: operation.showInReports,
          siengeStatus: 'pending',
          siengeError: '',
          createdBy: '',
          createdAt: queued.createdAt,
          url: null,
          thumbUrl: null,
          local: true,
          held: isHeldPhoto(operation),
          uploaded: operation.uploaded === true,
          queueError: queued.error,
          queueId: queued.id,
        },
      ];
    } else if (operation.command.type === 'delete_photo') {
      const { id } = operation.command;
      // Exclusão recusada: a foto continua na tela, com a recusa.
      photos = queued.error
        ? photos.map(photo => (photo.id === id ? { ...photo, queueError: queued.error, queueId: queued.id } : photo))
        : photos.filter(photo => photo.id !== id);
    } else if (operation.command.type === 'update_photo') {
      const { id, description, localId, showInReports } = operation.command;
      photos = photos.map(photo =>
        photo.id === id ? { ...photo, description, localId, showInReports, queueError: queued.error, queueId: queued.id } : photo,
      );
    }
  }

  return {
    reportId,
    exists: day.report !== null,
    status: day.report?.status ?? 'draft',
    siengeId: day.report?.siengeId ?? null,
    lastError: day.report?.lastError ?? '',
    baseVersion,
    content,
    crews: day.crews,
    photos,
    support,
    pending,
    failed: failed.filter(queued => !queued.conflict),
    conflict,
  };
}

/* ---------- situação e conferência ---------- */

export interface DiarySituation {
  key: 'sent' | 'error' | 'device' | 'draft' | 'empty';
  label: string;
}
export function diarySituation(
  view: Pick<DiaryView, 'status' | 'siengeId' | 'lastError' | 'pending' | 'exists' | 'conflict' | 'failed'>,
): DiarySituation {
  if (view.status === 'sent') return { key: 'sent', label: view.siengeId === null ? 'Enviado' : `Enviado · nº ${view.siengeId}` };
  if (view.pending > 0 && !view.conflict && view.failed.length === 0) return { key: 'device', label: 'Guardado no aparelho' };
  if (view.lastError) return { key: 'error', label: 'Erro no envio' };
  if (view.pending > 0) return { key: 'device', label: 'Guardado no aparelho' };
  return view.exists ? { key: 'draft', label: 'Rascunho' } : { key: 'empty', label: 'Sem diário' };
}

export interface CrewTotals {
  people: number;
  own: number;
  contractors: number;
  companies: number;
}
export function crewTotals(crews: readonly DailyCrew[]): CrewTotals {
  const clean = cleanCrews(crews);
  const own = clean.filter(crew => isDailyOwnCompany(crew.company)).reduce((sum, crew) => sum + crew.quantity, 0);
  const people = clean.reduce((sum, crew) => sum + crew.quantity, 0);
  return { people, own, contractors: people - own, companies: new Set(clean.map(crew => headcountKey(crew.company))).size };
}

export interface Conference {
  shifts: { label: string; hours: string; weather: string }[];
  rainfall: number | null;
  hasNotes: boolean;
  tasks: number;
  equipments: number;
  events: number;
  people: number;
  /** Uma linha por empresa (ou por função, nas obras da Dreamis), como vai ao Sienge: `via` diz se foi pela ligação,
   * pelo nome igual, no coringa ou se não segue (14/12/2026, regra 10; antes era só "ligada ou não"). */
  companies: { company: string; quantity: number; own: boolean; via: SiengeCrewVia }[];
  /** A obra é da Dreamis: a mão de obra vai por função e insumo, não por empresa e tipo de equipe. */
  resourceMode: boolean;
  /** O dia não tem mão de obra no histograma: o motivo (também o primeiro de `build.blocking`), ou nulo. */
  crewsMissing: string | null;
  /** Quem não vai ao Sienge (sem ligação, sem nome igual e sem coringa), para a caixa e o "Enviar mesmo assim"
   * (regra 11), ou nulo. `key` muda quando muda quem fica de fora: a marcação vale só para aquele grupo. */
  excluded: ExcludedNotice | null;
  /** A linha "Lista de presença" (regra 12): manhã e tarde, com pessoas e hora. Nulo quando o dia veio de leitura
   * antiga ou do pacote (não se sabe). */
  presence: string[] | null;
  photos: { toSend: number; withLocal: number; withoutLocal: number; alreadySent: number };
  /** Bloqueios e avisos do mesmo montador que o servidor usa no envio. */
  build: SiengeBuildResult;
}

/** O resumo do que vai ao Sienge, para a conferência antes do envio. */
export function conference(day: DiaryDay, view: DiaryView): Conference {
  const content = cleanContent(view.content);
  const crews = cleanCrews(view.crews);
  const report: DailyReport = {
    id: view.reportId,
    workId: day.workId,
    date: day.date,
    status: view.status,
    siengeBuildingId: day.report?.siengeBuildingId ?? null,
    siengeId: view.siengeId,
    sentAt: day.report?.sentAt ?? null,
    sentBy: day.report?.sentBy ?? null,
    lastError: view.lastError,
    version: view.baseVersion ?? 0,
    createdBy: day.report?.createdBy ?? '',
    createdAt: day.report?.createdAt ?? '',
    updatedBy: day.report?.updatedBy ?? '',
    updatedAt: day.report?.updatedAt ?? '',
    ...content,
  };
  const built = buildSiengeDailyReport({ report, crews, photos: view.photos, support: view.support });
  // Mesma regra da rota de envio (04/12/2026): sem mão de obra no dia, o envio para antes do Sienge.
  const crewsMissing = dailyCrewsBlocking(day.date, crews);
  const build = crewsMissing ? { ...built, body: null, blocking: [crewsMissing, ...built.blocking] } : built;
  const mode = view.support.dailyMode ?? 'type';
  const byCompany = new Map<string, Conference['companies'][number]>();
  for (const crew of crews) {
    const name = crewLinkName(crew, mode);
    const key = headcountKey(name);
    const own = isDailyOwnCompany(crew.company);
    const current = byCompany.get(key);
    if (current) {
      current.quantity += crew.quantity;
      current.own &&= own;
    } else
      byCompany.set(key, {
        company: name,
        quantity: crew.quantity,
        own,
        // A mesma ordem do envio: ligação feita à mão, nome igual, coringa (14/12/2026).
        via: resolveCrewRoute(name, view.support.companyLinks, view.support.crewTypes, mode).via,
      });
  }
  const siteOf = new Map(view.support.locals.map(local => [local.id, local.siengeSiteId]));
  const toSend = view.photos.filter(photo => photo.siengeStatus !== 'sent');
  const withLocal = toSend.filter(photo => photo.localId !== null && (siteOf.get(photo.localId) ?? null) !== null).length;
  const people = crews.reduce((sum, crew) => sum + crew.quantity, 0);
  return {
    resourceMode: mode === 'resource',
    shifts: content.shifts.map(shift => ({
      label: DAILY_SHIFT_LABEL[shift.key],
      hours: `${shift.startTime} às ${shift.finishTime}`,
      weather: DAILY_WEATHER_LABEL[shift.weather],
    })),
    rainfall: content.rainfall,
    hasNotes: content.notes.length > 0,
    tasks: content.tasks.length,
    equipments: content.equipments.length,
    events: content.events.length,
    people,
    companies: [...byCompany.values()].sort(
      (a, b) => Number(b.own) - Number(a.own) || b.quantity - a.quantity || a.company.localeCompare(b.company, 'pt-BR'),
    ),
    photos: { toSend: toSend.length, withLocal, withoutLocal: toSend.length - withLocal, alreadySent: view.photos.length - toSend.length },
    crewsMissing,
    excluded: excludedNotice(build.excluded, people, mode === 'resource'),
    presence: presenceLines(day.presence),
    build,
  };
}

/** Empresas do dia cujo nome não bate com nenhum tipo de equipe do Sienge: são as que precisam de ligação
 * feita à mão (para o painel de ligações, que mostra a ligação atual de cada uma). Desde 14/12/2026 entram também
 * as empresas sem ligação dos últimos 30 dias (`unlinked`, as do aviso do topo), para o "Ligar agora" achar a linha
 * delas mesmo quando não estão na lista do dia. O coringa nunca é linha: ele tem a lista própria no fim (regra 5). */
export function companiesToLink(
  crews: readonly DailyCrew[],
  crewTypes: DailySupport['crewTypes'],
  mode: SiengeDailyMode = 'type',
  unlinked: readonly Pick<UnlinkedCompany, 'name'>[] = [],
): string[] {
  const names = new Map<string, string>();
  for (const crew of cleanCrews(crews)) {
    const name = crewLinkName(crew, mode);
    if (resolveCrewTypeId(name, [], crewTypes, mode) === null) names.set(headcountKey(name), name);
  }
  for (const { name } of unlinked) {
    const key = headcountKey(name);
    if (key && !names.has(key) && resolveCrewTypeId(name, [], crewTypes, mode) === null) names.set(key, name);
  }
  names.delete(WILDCARD_CREW_KEY);
  return [...names.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

/* ---------- empresa sem ligação com o Sienge (14/12/2026) ---------- */

/* Modelo aprovado pelo usuário em 14/12/2026 ("sugerir, avisar e confirmar"), depois que o Blentt mandou de 18 a 25
 * pessoas a menos por dia ao Sienge (de 02 a 14/12) porque a lista de presença passou a trazer os nomes do portal. Aqui
 * ficam os textos da tela, puros e testados em tests/diary-coringa-ui.test.ts: o aviso do topo (regras 6 a 8), a caixa
 * de quem fica de fora (regra 11), a linha da lista de presença (regra 12) e o aviso de lista mexida depois do envio
 * (regra 13). As regras do envio em si estão em src/domain/sienge-daily-report.ts. */

const plural = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`;

/** "A", "A e B", "A, B e C". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
}

/** "09h20" no fuso de Brasília. */
export const brasiliaClock = (iso: string) => brasiliaTime(iso).replace(':', 'h');

/** Regra 12: "Manhã: 52 pessoas, alterada às 09h20"; turno sem lista: "Tarde: ainda não enviada". Nulo quando não se
 * sabe (dia lido antes de 14/12/2026 ou aberto pelo pacote). */
export function presenceLines(presence: readonly DailyPresenceSummary[] | undefined): string[] | null {
  if (!presence) return null;
  return PRESENCE_SHIFTS.map(shift => {
    const list = presence.find(item => item.shift === shift);
    return list
      ? `${SHIFT_LABEL[shift]}: ${plural(list.people, 'pessoa', 'pessoas')}, alterada às ${brasiliaClock(list.updatedAt)}`
      : `${SHIFT_LABEL[shift]}: ainda não enviada`;
  });
}

export interface ExcludedNotice {
  /** "5 pessoas de 2 empresas não vão ao Sienge" (em negrito na tela). */
  title: string;
  /** "(IMPERMAD 2, LIMA 3). O diário sai com 47 de 52." */
  detail: string;
  /** "Enviar mesmo assim, sem estas 5 pessoas". */
  confirmLabel: string;
  key: string;
}

/** Regra 11: a caixa de quem não vai ao Sienge, com o total que sai. Nulo quando ninguém fica de fora. */
export function excludedNotice(
  excluded: Pick<SiengeBuildResult['excluded'], 'people' | 'names'>,
  total: number,
  resourceMode = false,
): ExcludedNotice | null {
  if (excluded.people <= 0) return null;
  const who = plural(excluded.names.length, resourceMode ? 'função' : 'empresa', resourceMode ? 'funções' : 'empresas');
  const list = excluded.names.map(item => `${item.name} ${item.quantity}`).join(', ');
  return {
    title: `${plural(excluded.people, 'pessoa', 'pessoas')} de ${who} não ${excluded.people === 1 ? 'vai' : 'vão'} ao Sienge`,
    detail: `(${list}). O diário sai com ${Math.max(0, total - excluded.people)} de ${total}.`,
    confirmLabel: `Enviar mesmo assim, sem ${excluded.people === 1 ? 'esta pessoa' : `estas ${excluded.people} pessoas`}`,
    key: excluded.names.map(item => `${headcountKey(item.name)}:${item.quantity}`).join('|'),
  };
}

/** As empresas do aviso do topo que continuam sem ligação: a ligação feita neste aparelho (ainda na fila) já tira a
 * empresa do aviso, sem esperar a próxima leitura. O coringa não conta como ligação (regra 6). */
export function pendingUnlinked(unlinked: readonly UnlinkedCompany[] | undefined, support: DailySupport): UnlinkedCompany[] {
  return (unlinked ?? []).filter(
    item =>
      item.key !== WILDCARD_CREW_KEY &&
      resolveCrewLink(item.name, support.companyLinks, support.crewTypes, support.dailyMode ?? 'type').id === null,
  );
}

/** Regras 6 e 7, para o administrador: "Blentt · 2 empresas da lista de presença vão ao Sienge no coringa". */
export function unlinkedAdminTitle(workName: string, count: number, wildcard: boolean, resourceMode = false): string {
  const who = plural(count, resourceMode ? 'função' : 'empresa', resourceMode ? 'funções' : 'empresas');
  const one = count === 1;
  const where = wildcard ? `${one ? 'vai' : 'vão'} ao Sienge no coringa` : `não ${one ? 'vai' : 'vão'} ao Sienge`;
  return `${workName} · ${who} da lista de presença ${where}`;
}

/** A linha de cada empresa no aviso do administrador, depois do nome em negrito: ": na lista desde 02/12, 48
 * pessoas·dia." */
export const unlinkedAdminLine = (item: Pick<UnlinkedCompany, 'since' | 'personDays'>) =>
  `: na lista desde ${formatDay(item.since, false)}, ${plural(item.personDays, 'pessoa·dia', 'pessoas·dia')}.`;

/** Regra 8, para quem preenche e não é administrador: o aviso curto, sem botão. `wildcardLabel` é o nome do coringa
 * válido, ou nulo sem coringa. */
export function unlinkedEditorText(names: readonly string[], wildcardLabel: string | null, resourceMode = false): string {
  const one = names.length === 1;
  if (wildcardLabel)
    return `${joinNames(names)} ${one ? 'vai' : 'vão'} ao Sienge no coringa (${wildcardLabel}) até o administrador ligar. Ele já foi avisado.`;
  return `${joinNames(names)} ainda não ${one ? 'tem' : 'têm'} ${resourceMode ? 'insumo de mão de obra' : 'tipo de equipe'} no Sienge: a mão de obra ${one ? 'dela' : 'delas'} não segue. O administrador já foi avisado.`;
}

/** Regra 13: no diário enviado, a lista de presença mexida depois do envio. Nada é reenviado sozinho: o texto diz como
 * está no Sienge e como corrigir. Com a foto do envio (`sentCrews`, desde a 0077), diz quantas pessoas a mais ou a
 * menos, ou que mudou de composição; com a mesma mão de obra do envio (a lista foi salva de novo sem mudar), não avisa.
 * Sem a foto (diário enviado antes da 0077), avisa sem a conta. `current` são as linhas de hoje (`build.lines`). */
export function crewsChangedNotice(
  day: Pick<DiaryDay, 'report' | 'sentCrews' | 'crewsChangedAt'>,
  current: readonly SiengeCrewCount[],
): string | null {
  const sentAt = day.report?.status === 'sent' ? day.report.sentAt : null;
  if (!sentAt || !day.crewsChangedAt) return null;
  const sentMs = Date.parse(sentAt);
  const changedMs = Date.parse(day.crewsChangedAt);
  if (!Number.isFinite(sentMs) || !Number.isFinite(changedMs) || changedMs <= sentMs) return null;
  let count = '';
  if (day.sentCrews) {
    const sum = (lines: readonly SiengeCrewCount[]) => lines.reduce((total, line) => total + line.quantity, 0);
    const diff = sum(current) - sum(day.sentCrews);
    if (diff > 0) count = ` e tem ${plural(diff, 'pessoa', 'pessoas')} a mais`;
    else if (diff < 0) count = ` e tem ${plural(-diff, 'pessoa', 'pessoas')} a menos`;
    else {
      const shape = (lines: readonly SiengeCrewCount[]) =>
        lines
          .filter(line => line.quantity > 0)
          .map(line => `${headcountKey(line.name)}:${line.quantity}`)
          .sort()
          .join('|');
      if (shape(current) === shape(day.sentCrews)) return null;
      count = ' e mudou de composição';
    }
  }
  // Em dias diferentes, a hora sozinha confunde: vai a data junto.
  const sameDay = todayInSaoPaulo(new Date(sentMs)) === todayInSaoPaulo(new Date(changedMs));
  const at = (ms: number) =>
    `${sameDay ? '' : `em ${formatDay(todayInSaoPaulo(new Date(ms)), false)} `}às ${brasiliaClock(new Date(ms).toISOString())}`;
  return `A lista de presença mudou depois do envio. Enviado ${at(sentMs)}; a lista foi mexida ${at(changedMs)}${count}. No Sienge está como no envio. Para corrigir, o administrador exclui o diário no Sienge e ele volta a rascunho para reenviar.`;
}
