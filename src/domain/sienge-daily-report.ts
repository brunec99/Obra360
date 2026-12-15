import {
  DAILY_LIMITS,
  DAILY_SHIFT_KEYS,
  DAILY_SHIFT_LABEL,
  type DailyCompanyLink,
  type DailyCrew,
  type DailyEquipmentStatus,
  type DailyLocal,
  type DailyPhoto,
  type DailyReport,
  type DailyShiftKey,
  type DailySupport,
  type DailyWeather,
  type SiengeOption,
} from './daily-report';
import { headcountKey, isOwnCompany } from './headcount';
import type { SiengeDailyMode } from './sienge-account';

/** Diário de Obra (2.4), 24/11/2026: montagem pura do que vai ao Sienge. O servidor usa no envio e a tela
 * usa na conferência antes de enviar, para as duas mostrarem exatamente o mesmo corpo, os mesmos bloqueios
 * e os mesmos avisos. Formato da especificação oficial (Swagger `construction-daily-report-v1`):
 *
 *   POST /construction-daily-report
 *   POST /construction-daily-report/{buildingId}/{id}/attachments?description=&locationId=&showInReports=
 *        (multipart, campo `file`; a documentação diz `localId`, que o Sienge ignora — ver
 *        `uploadDailyAttachment`)
 *
 * Turno e clima vão em inglês, como na documentação do POST. Confirmado com gravação real no Atmos em
 * 24/11/2026: o Sienge aceitou "Morning/Afternoon/Night" e "Fine/Light rain/Heavy rain" e gravou
 * "Manhã/Tarde/Noite" e "Aberto/Chuva leve/Chuva Forte", que é o que a leitura devolve. "Unworkable"
 * (Impraticável) não foi testado. Nenhum outro ponto do sistema escreve esses textos. */
export const SIENGE_SHIFT: Record<DailyShiftKey, string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  night: 'Night',
};
export const SIENGE_WEATHER: Record<DailyWeather, string> = {
  fine: 'Fine',
  light_rain: 'Light rain',
  heavy_rain: 'Heavy rain',
  unworkable: 'Unworkable',
};

export type SiengeCrewAssignment = 'DIRECT_LABOR' | 'INDIRECT_LABOR' | 'THIRD_PARTY';
export type SiengeEquipmentStatus = 'IN_USE' | 'IDLE' | 'OUT_OF_ORDER';
const SIENGE_EQUIPMENT_STATUS: Record<DailyEquipmentStatus, SiengeEquipmentStatus> = {
  in_use: 'IN_USE',
  idle: 'IDLE',
  out_of_order: 'OUT_OF_ORDER',
};

export interface SiengeDailyReportBody {
  buildingId: number;
  /** `yyyy-MM-dd`. */
  date: string;
  notes?: string;
  /** Código de usuário do Sienge de quem envia. */
  responsibleId?: string;
  rainfallIndex?: number;
  /** Obrigatório, ao menos um. `description` e `weatherCondition` saem de `SIENGE_SHIFT` e `SIENGE_WEATHER`. */
  shifts: { description: string; startTime: string; finishTime: string; weatherCondition: string }[];
  detachedTasks?: { description: string; notes?: string; quantity?: number; unitOfMeasure?: string; siteId?: number }[];
  events?: { description: string; eventTypeId: number }[];
  crews?: SiengeDailyCrew[];
  equipments?: SiengeDailyEquipment[];
}

/** Uma linha de mão de obra. Modo `type` (ATR): `crewTypeId`, o tipo de equipe. Modo `resource` (Dreamis):
 * `resourceId`, o insumo de mão de obra do orçamento (confirmado no diário de teste nº 151 do Tauá, 05/12/2026). */
export type SiengeDailyCrew = ({ crewTypeId: number } | { resourceId: number }) & { quantity: number; assignment: SiengeCrewAssignment };
/** Uma linha de equipamento: `equipmentTypeId` no modo `type`, `resourceId` (insumo de equipamento) no `resource`. */
export type SiengeDailyEquipment = ({ equipmentTypeId: number } | { resourceId: number }) & {
  quantity: number;
  status: SiengeEquipmentStatus;
};

export interface SiengeBuildInput {
  report: DailyReport;
  crews: DailyCrew[];
  photos: DailyPhoto[];
  support: Pick<DailySupport, 'siengeBuildingId' | 'locals' | 'companyLinks' | 'crewTypes' | 'siengeUserCode'> & {
    /** Modo da mão de obra. Sem ele, `type` (ATR). */
    dailyMode?: SiengeDailyMode;
    /** Modo do equipamento (08/12/2026). Sem ele, o mesmo da mão de obra, como era. */
    equipmentMode?: SiengeDailyMode;
  };
}

/** Uma empresa (modo `type`) ou função (modo `resource`) com a quantidade de pessoas do dia. */
export interface SiengeCrewCount {
  name: string;
  quantity: number;
}

/** Como cada empresa (ou função) do dia vai ao Sienge, para a conferência e para a foto do envio (`sent_crews`):
 * - `link`: ligação feita à mão em "Ligações com o Sienge";
 * - `name`: o tipo de equipe (ou insumo) com o mesmo nome no Sienge;
 * - `wildcard`: o coringa da conta, em último caso (14/12/2026);
 * - `excluded`: não vai (sem ligação, sem nome igual e sem coringa, ou ligação inválida). */
export type SiengeCrewVia = 'link' | 'name' | 'wildcard' | 'excluded';
export interface SiengeCrewLine extends SiengeCrewCount {
  /** O código que segue ao Sienge; nulo quando `excluded`. */
  id: number | null;
  via: SiengeCrewVia;
}

export interface SiengeBuildResult {
  /** Nulo quando há algum bloqueio. */
  body: SiengeDailyReportBody | null;
  /** Impedem o envio. */
  blocking: string[];
  /** Não impedem: dizem o que vai ficar de fora. */
  warnings: string[];
  /** Cada empresa (ou função) do dia e como vai, na ordem do nome. */
  lines: SiengeCrewLine[];
  /** O que foi no coringa (14/12/2026): o nome do tipo de equipe (ou insumo) coringa, as pessoas e quem. Nulo quando
   * ninguém foi no coringa. */
  wildcard: { id: number; label: string; people: number; names: SiengeCrewCount[] } | null;
  /** O que NÃO vai ao Sienge (sem ligação, sem nome igual e sem coringa): o envio pede “Enviar mesmo assim”. As
   * ligações inválidas não entram aqui: elas bloqueiam. */
  excluded: { people: number; names: SiengeCrewCount[] };
}

const DAILY_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** `HH:mm` de 00:00 a 23:59. */
export const isDailyTime = (value: unknown): value is string => typeof value === 'string' && DAILY_TIME.test(value);
/** Jornada que o Sienge aceita: as duas horas válidas e o fim depois do início. */
export const isDailyShiftTimeValid = (shift: { startTime: string; finishTime: string }) =>
  isDailyTime(shift.startTime) && isDailyTime(shift.finishTime) && shift.finishTime > shift.startTime;

const plural = (count: number, one: string, many: string) => (count === 1 ? `1 ${one}` : `${count} ${many}`);

/** Mão de obra direta no diário: a própria (ATR e Takt, `isOwnCompany`) e a da Dreamis, dona do Tauá ("DREAMIS
 * ALBERTO FOLLONI SPE", nome que a lista de presença traz do portal desde 04/12/2026). Nos diários feitos à mão
 * no Sienge da Dreamis, engenheiro, mestre e almoxarife vão como DIRECT_LABOR. Só o diário usa: a Dreamis não
 * entra em `isOwnCompany`, que viraria "ATR" na lista de presença (`histogramCompany`). Puro. */
export const isDailyOwnCompany = (company: string) => isOwnCompany(company) || /^dreamis\b/.test(headcountKey(company));

/** O que liga uma linha de mão de obra ao Sienge: a EMPRESA no modo `type` (ATR, um tipo de equipe por empresa) e
 * a FUNÇÃO no modo `resource` (Dreamis, um insumo de mão de obra por função: "Pedreiro", "Carpinteiro"). Puro. */
export const crewLinkName = (crew: Pick<DailyCrew, 'company' | 'role'>, mode: SiengeDailyMode = 'type') =>
  mode === 'resource' ? crew.role : crew.company;

/** Grupo do insumo que o orçamento da ATR põe antes do nome ("Pessoal / Carpinteiro", "Pessoal / Servente I"):
 * sai para a função casar pelo nome. Só esse prefixo: tirar qualquer "grupo / " faria nomes de serviço casarem com
 * função por acidente. */
const RESOURCE_GROUP_PREFIX = /^pessoal\s*\/\s*/;
/** O nome do tipo de equipe ou do insumo como chave de comparação com a empresa ou a função. */
export const crewOptionKey = (label: string) => headcountKey(label).replace(RESOURCE_GROUP_PREFIX, '');

/** O coringa (14/12/2026, decisão do usuário: "em último caso precisamos ter uma empresa coringa"): o tipo de equipe
 * (ATR) ou insumo de mão de obra (Dreamis) que recebe a empresa ou função sem ligação e sem nome igual no Sienge, para
 * ninguém ficar fora do efetivo. Um por conta do Sienge, escolhido pelo administrador em "Ligações com o Sienge", e
 * guardado em `sienge_crew_links` como uma ligação com esta chave (nenhum nome do histograma vira "*coringa": a chave
 * de empresa é o nome sem acento e minúsculo, e a lista de presença não traz asterisco). */
export const WILDCARD_CREW_COMPANY = '*coringa';
export const WILDCARD_CREW_KEY = headcountKey(WILDCARD_CREW_COMPANY);
export const isWildcardLink = (link: Pick<DailyCompanyLink, 'companyKey'>) => link.companyKey === WILDCARD_CREW_KEY;
/** O código do coringa ligado na conta, ou nulo. */
export const wildcardCrewTypeId = (links: readonly DailyCompanyLink[]) => links.find(isWildcardLink)?.crewTypeId ?? null;

/** O coringa como vale para o envio: o código, o nome no Sienge e se ainda é válido. Com a lista do Sienge carregada,
 * coringa que não está nela (tipo de equipe desativado; na Dreamis, insumo fora do orçamento desta obra) não vale:
 * a mão de obra sem ligação fica de fora, como sem coringa. Lista vazia (Sienge fora) não invalida. Puro. */
export function wildcardOption(
  links: readonly DailyCompanyLink[],
  crewTypes: readonly SiengeOption[],
): { id: number; label: string; valid: boolean } | null {
  const id = wildcardCrewTypeId(links);
  if (id === null) return null;
  const type = crewTypes.find(item => item.id === id);
  return { id, label: type?.label ?? `cód. ${id}`, valid: crewTypes.length === 0 || !!type };
}

/** O que a ligação de uma empresa (modo `type`) ou função (modo `resource`) do histograma dá:
 * - `id`: o código que segue ao Sienge. 1º a ligação feita à mão; 2º o tipo de equipe ou insumo cujo nome no Sienge é
 *   o mesmo (sem acento, caixa nem espaço sobrando; no insumo, sem o grupo "Pessoal / "). Sem os dois, nulo.
 * - `invalid`: no modo `resource`, com a lista de insumos carregada, o código ligado à mão que NÃO está nela: é insumo
 *   que não é de mão de obra (categoria OTHER, como o 5502 "Operador de maquinário" do Tauá, que a API recusou em
 *   08/12/2026) ou que saiu do orçamento da obra. Aí `id` é nulo e o envio para (`buildSiengeDailyReport`), para o
 *   administrador trocar a ligação em vez de receber a recusa do Sienge. Lista vazia (Sienge fora) não invalida nada. */
export function resolveCrewLink(
  company: string,
  links: readonly DailyCompanyLink[],
  crewTypes: readonly SiengeOption[],
  mode: SiengeDailyMode = 'type',
): { id: number | null; invalid: number | null } {
  const key = headcountKey(company);
  if (!key || key === WILDCARD_CREW_KEY) return { id: null, invalid: null };
  const link = links.find(item => item.companyKey === key);
  if (link) {
    if (mode === 'resource' && crewTypes.length > 0 && !crewTypes.some(type => type.id === link.crewTypeId))
      return { id: null, invalid: link.crewTypeId };
    return { id: link.crewTypeId, invalid: null };
  }
  return { id: crewTypes.find(type => crewOptionKey(type.label) === key)?.id ?? null, invalid: null };
}

/** Como a empresa (ou função) vai ao Sienge, com o coringa em último caso (14/12/2026): 1º a ligação feita à mão; 2º o
 * nome igual; 3º o coringa da conta, quando válido (`wildcardOption`). Ligação inválida (`invalid`) não cai no coringa:
 * ela bloqueia o envio, para o administrador trocar. Puro. */
export function resolveCrewRoute(
  company: string,
  links: readonly DailyCompanyLink[],
  crewTypes: readonly SiengeOption[],
  mode: SiengeDailyMode = 'type',
): { id: number | null; via: SiengeCrewVia; invalid: number | null } {
  const { id, invalid } = resolveCrewLink(company, links, crewTypes, mode);
  if (id !== null) {
    const key = headcountKey(company);
    return { id, via: links.some(link => link.companyKey === key) ? 'link' : 'name', invalid: null };
  }
  if (invalid !== null) return { id: null, via: 'excluded', invalid };
  const wildcard = wildcardOption(links, crewTypes);
  if (wildcard?.valid && headcountKey(company)) return { id: wildcard.id, via: 'wildcard', invalid: null };
  return { id: null, via: 'excluded', invalid: null };
}

const countText = (items: readonly SiengeCrewCount[]) => items.map(item => `${item.name} ${item.quantity}`).join(', ');

/** A linha que o envio acrescenta às observações do diário quando alguém foi no coringa: a linha de mão de obra do
 * Sienge não tem campo de nome, e sem isto ninguém saberia quem é "OUTRAS EMPRESAS". Puro. */
export const wildcardNotesLine = (label: string, names: readonly SiengeCrewCount[]) =>
  `Mão de obra no coringa ${label}: ${countText(names)}.`;

/** O texto de quem fica de fora do Sienge, para a confirmação "Enviar mesmo assim" (regra 11) e a recusa da rota quando
 * ela não vem marcada. Puro. */
export function excludedConfirmMessage(excluded: SiengeBuildResult['excluded'], mode: SiengeDailyMode = 'type'): string {
  const who = plural(excluded.names.length, mode === 'resource' ? 'função' : 'empresa', mode === 'resource' ? 'funções' : 'empresas');
  return `${plural(excluded.people, 'pessoa', 'pessoas')} de ${who} não ${excluded.people === 1 ? 'vai' : 'vão'} ao Sienge (${countText(excluded.names)}). Para enviar assim, marque "Enviar mesmo assim" na conferência.`;
}

/** O aviso de quem não segue ao Sienge, como sai em `warnings`, ou nulo. Exportado para a conferência, que já mostra
 * a caixa de quem fica de fora (regra 11) e tira este aviso da lista para não repetir os mesmos nomes. */
export function excludedWarning(excluded: Pick<SiengeBuildResult['excluded'], 'names'>, mode: SiengeDailyMode = 'type'): string | null {
  if (!excluded.names.length) return null;
  const one = excluded.names.length === 1;
  return mode === 'resource'
    ? `${one ? 'Função' : 'Funções'} sem insumo de mão de obra no Sienge (a mão de obra ${one ? 'dela' : 'delas'} não segue): ${countText(excluded.names)}.`
    : `${one ? 'Empresa' : 'Empresas'} sem tipo de equipe no Sienge (a mão de obra ${one ? 'dela' : 'delas'} não segue): ${countText(excluded.names)}.`;
}

/** O código do Sienge de uma empresa ou função, ou nulo (sem ligação, ou ligação inválida: ver `resolveCrewLink`). */
export function resolveCrewTypeId(
  company: string,
  links: readonly DailyCompanyLink[],
  crewTypes: readonly SiengeOption[],
  mode: SiengeDailyMode = 'type',
): number | null {
  return resolveCrewLink(company, links, crewTypes, mode).id;
}

/** Monta o corpo do POST e diz o que impede o envio e o que vai ficar de fora. Campo opcional vazio não
 * entra no corpo: o Sienge trata ausência e vazio de formas diferentes, e ausência é o caminho seguro. */
export function buildSiengeDailyReport(input: SiengeBuildInput): SiengeBuildResult {
  const { report, crews, photos, support } = input;
  const mode = support.dailyMode ?? 'type';
  const equipmentMode = support.equipmentMode ?? mode;
  const blocking: string[] = [];
  const warnings: string[] = [];
  const localById = new Map(support.locals.map(local => [local.id, local]));

  if (support.siengeBuildingId === null) blocking.push('A obra não está ligada a um empreendimento do Sienge.');

  // Turnos: na ordem do dia, um por chave (o rascunho já garante; aqui é a última conferência).
  const shifts = DAILY_SHIFT_KEYS.flatMap(key => report.shifts.filter(shift => shift.key === key).slice(0, 1));
  if (!shifts.length) blocking.push('Informe ao menos um turno trabalhado.');
  for (const shift of shifts) {
    if (!isDailyShiftTimeValid(shift))
      blocking.push(`Turno ${DAILY_SHIFT_LABEL[shift.key]}: horário inválido. Use HH:mm, com o fim depois do início.`);
  }

  // Fotos: só as que ainda vão subir. As que já estão no Sienge não mudam mais.
  const pendingPhotos = photos.filter(photo => photo.siengeStatus !== 'sent');
  const undescribed = pendingPhotos.filter(photo => !photo.description.trim()).length;
  if (undescribed) blocking.push(`${plural(undescribed, 'foto', 'fotos')} sem descrição. O Sienge exige a descrição.`);
  const outOfPhotoReport = pendingPhotos.filter(photo => siengePhotoQuery(photo, support.locals).localId === undefined).length;
  if (outOfPhotoReport)
    warnings.push(
      `${plural(outOfPhotoReport, 'foto', 'fotos')} sem local ligado ao Sienge: ${outOfPhotoReport === 1 ? 'fica' : 'ficam'} fora do Relatório Fotográfico.`,
    );

  // Mão de obra: uma linha por tipo de equipe (somando as funções da empresa) ou, no modo `resource`, por insumo
  // de mão de obra (somando as empresas da função). O Sienge não repete o insumo no mesmo diário: nos 60 diários
  // mais recentes do Tauá, feitos à mão, nenhum tinha o mesmo insumo duas vezes.
  // Desde 14/12/2026, o que não tem ligação nem nome igual vai no coringa da conta, quando há um válido; sem ele, fica
  // de fora e o envio pede "Enviar mesmo assim".
  const crewByType = new Map<number, { quantity: number; own: boolean }>();
  const lineByKey = new Map<string, SiengeCrewLine>();
  const invalidLinks = new Map<string, { name: string; code: number }>();
  for (const crew of crews) {
    if (!Number.isInteger(crew.quantity) || crew.quantity <= 0) continue;
    const name = crewLinkName(crew, mode);
    const key = headcountKey(name);
    const route = resolveCrewRoute(name, support.companyLinks, support.crewTypes, mode);
    const line = lineByKey.get(key);
    if (line) line.quantity += crew.quantity;
    else lineByKey.set(key, { name, quantity: crew.quantity, id: route.id, via: route.via });
    if (route.id === null) {
      if (route.invalid !== null) invalidLinks.set(key, { name, code: route.invalid });
      continue;
    }
    const own = isDailyOwnCompany(crew.company);
    const current = crewByType.get(route.id);
    // Tipo que junta própria e terceira vai como terceira: é o que não subestima o empreiteiro.
    if (current) crewByType.set(route.id, { quantity: current.quantity + crew.quantity, own: current.own && own });
    else crewByType.set(route.id, { quantity: crew.quantity, own });
  }
  const lines = [...lineByKey.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const counts = (via: SiengeCrewVia) =>
    lines.filter(line => line.via === via && !invalidLinks.has(headcountKey(line.name))).map(({ name, quantity }) => ({ name, quantity }));
  const sum = (items: readonly SiengeCrewCount[]) => items.reduce((total, item) => total + item.quantity, 0);
  const wildcardNames = counts('wildcard');
  const option = wildcardOption(support.companyLinks, support.crewTypes);
  const wildcard =
    wildcardNames.length && option ? { id: option.id, label: option.label, people: sum(wildcardNames), names: wildcardNames } : null;
  const excludedNames = counts('excluded');
  const excluded = { people: sum(excludedNames), names: excludedNames };
  if (wildcard) {
    const one = wildcard.people === 1;
    warnings.push(
      `${plural(wildcard.people, 'pessoa', 'pessoas')} de ${plural(wildcard.names.length, mode === 'resource' ? 'função' : 'empresa', mode === 'resource' ? 'funções' : 'empresas')} sem ligação ${one ? 'vai' : 'vão'} no coringa ${wildcard.label} (${countText(wildcard.names)}). Os nomes vão nas observações do diário.`,
    );
  }
  if (option && !option.valid && (excluded.people > 0 || wildcardNames.length))
    warnings.push(
      mode === 'resource'
        ? `O coringa (cód. ${option.id}) não é insumo de mão de obra do orçamento desta obra: não vale aqui. O administrador troca em "Ligações com o Sienge".`
        : `O coringa (cód. ${option.id}) não está mais ativo no Sienge: não vale. O administrador troca em "Ligações com o Sienge".`,
    );
  const excludedText = excludedWarning(excluded, mode);
  if (excludedText) warnings.push(excludedText);
  // Ligação a insumo que a API recusaria (não é mão de obra, ou saiu do orçamento): o Sienge devolveria "O insumo X
  // não é do tipo esperado" e nada entraria. Melhor parar aqui, dizendo qual função e qual código trocar.
  if (invalidLinks.size) {
    const items = [...invalidLinks.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    const one = items.length === 1;
    blocking.push(
      `${one ? 'Função ligada a um insumo' : 'Funções ligadas a insumos'} que o Sienge não aceita como mão de obra (não ${one ? 'é' : 'são'} de mão de obra no orçamento da obra, ou ${one ? 'saiu' : 'saíram'} dele): ${items.map(item => `${item.name} → cód. ${item.code}`).join(', ')}. O administrador troca a ligação em "Ligações com o Sienge", seção Funções.`,
    );
  }

  // Atividades: o local só vai quando está ligado ao código do Sienge.
  let tasksWithoutSite = 0;
  const detachedTasks = report.tasks.map(task => {
    const item: NonNullable<SiengeDailyReportBody['detachedTasks']>[number] = {
      description: task.description.trim().slice(0, DAILY_LIMITS.taskDescription),
    };
    if (task.notes.trim()) item.notes = task.notes.trim();
    if (task.quantity !== null && task.quantity > 0) item.quantity = task.quantity;
    if (task.unit) item.unitOfMeasure = task.unit;
    if (task.localId !== null) {
      const siteId = localById.get(task.localId)?.siengeSiteId ?? null;
      if (siteId === null) tasksWithoutSite++;
      else item.siteId = siteId;
    }
    return item;
  });
  if (tasksWithoutSite)
    warnings.push(
      `${plural(tasksWithoutSite, 'atividade', 'atividades')} com local sem código do Sienge: ${tasksWithoutSite === 1 ? 'vai' : 'vão'} sem local.`,
    );

  // Sem o usuário do Sienge ligado, o Sienge gravaria o usuário da integração (SIENGEAPI) como responsável
  // e todo diário pareceria feito pela mesma pessoa. Decisão do usuário (24/11/2026): ligar é obrigatório.
  const responsibleId = support.siengeUserCode.trim();
  if (!responsibleId)
    blocking.push('Ligue seu usuário do Sienge antes de enviar (em "Ligações com o Sienge"): ele vai como responsável do diário.');

  const result = { lines, wildcard, excluded };
  if (blocking.length || support.siengeBuildingId === null) return { body: null, blocking, warnings, ...result };

  const body: SiengeDailyReportBody = {
    buildingId: support.siengeBuildingId,
    date: report.date,
    shifts: shifts.map(shift => ({
      description: SIENGE_SHIFT[shift.key],
      startTime: shift.startTime,
      finishTime: shift.finishTime,
      weatherCondition: SIENGE_WEATHER[shift.weather],
    })),
  };
  const notes = [report.notes.trim(), wildcard ? wildcardNotesLine(wildcard.label, wildcard.names) : ''].filter(Boolean).join('\n\n');
  if (notes) body.notes = notes;
  if (responsibleId) body.responsibleId = responsibleId;
  if (report.rainfall !== null) body.rainfallIndex = report.rainfall;
  if (detachedTasks.length) body.detachedTasks = detachedTasks;
  if (report.events.length)
    body.events = report.events.map(event => ({ description: event.description.trim(), eventTypeId: event.typeId }));
  if (crewByType.size)
    body.crews = [...crewByType.entries()].map(([id, crew]) => ({
      ...(mode === 'resource' ? { resourceId: id } : { crewTypeId: id }),
      quantity: crew.quantity,
      assignment: crew.own ? 'DIRECT_LABOR' : 'THIRD_PARTY',
    }));
  if (report.equipments.length)
    body.equipments = report.equipments.map(equipment => ({
      ...(equipmentMode === 'resource' ? { resourceId: equipment.typeId } : { equipmentTypeId: equipment.typeId }),
      quantity: equipment.quantity,
      status: SIENGE_EQUIPMENT_STATUS[equipment.status],
    }));
  return { body, blocking, warnings, ...result };
}

/** Parâmetros da rota de anexo. `localId` e `showInReports` só vão quando o local da foto está ligado ao
 * Sienge: sem local o Sienge guarda a foto como anexo comum, fora do Relatório Fotográfico. */
export function siengePhotoQuery(
  photo: DailyPhoto,
  locals: readonly DailyLocal[],
): { description: string; localId?: number; showInReports?: boolean } {
  const description = photo.description.trim();
  const siteId = photo.localId === null ? null : (locals.find(local => local.id === photo.localId)?.siengeSiteId ?? null);
  if (siteId === null) return { description };
  return { description, localId: siteId, showInReports: photo.showInReports };
}

/* ---------- usuário do Sienge de quem preenche ---------- */

/** Partes do e-mail que não são nome (engenharia@, obra@, sst@...). */
const NOT_NAME = new Set(['engenharia', 'obra', 'obras', 'sst', 'almoxarifado', 'contato', 'financeiro', 'adm', 'administrativo']);
const tokens = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(token => token.length >= 3 && !NOT_NAME.has(token));

/** Um usuário do Sienge (`GET /users`). `id` é o login, em maiúsculas ("AMANDA.CAMARGO"). */
export interface SiengeUser {
  id: string;
  name: string;
  email: string;
  active: boolean;
}

/** Ids do Sienge são maiúsculos: o que a pessoa digita vira o id. Puro. */
export const normalizeSiengeUserCode = (text: unknown) =>
  String(text ?? '')
    .trim()
    .toUpperCase();

/** Formato plausível de id (o mesmo do formulário de compras). Não diz que existe: diz que vale procurar, e
 * impede que lixo vire chamada ao Sienge. Puro. */
export const isSiengeUserCodeFormat = (text: unknown) => /^[A-Z0-9][A-Z0-9._-]{1,49}$/.test(normalizeSiengeUserCode(text));

/** A lista de `GET /users` limpa: id em maiúsculas, sem repetidos e sem itens sem id. Puro. */
export function normalizeSiengeUsers(results: readonly unknown[]): SiengeUser[] {
  const byId = new Map<string, SiengeUser>();
  for (const raw of results) {
    if (!raw || typeof raw !== 'object') continue;
    const { id, name, email, active } = raw as { id?: unknown; name?: unknown; email?: unknown; active?: unknown };
    const code = typeof id === 'string' ? normalizeSiengeUserCode(id) : '';
    if (!code || byId.has(code)) continue;
    byId.set(code, {
      id: code,
      name: typeof name === 'string' ? name.trim() : '',
      email: typeof email === 'string' ? email.trim() : '',
      active: active === true,
    });
  }
  return [...byId.values()];
}

/** O e-mail só com a primeira letra antes do @ ("y***@atr.com.br"). Puro. */
export function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.trim().split('@');
  return local && domain ? `${local[0]}***@${domain}` : '';
}
/** Como chamar o dono do login na confirmação: o nome; sem nome, o e-mail mascarado; sem nada, o login. */
const ownerLabel = (user: SiengeUser) => user.name || maskEmail(user.email) || user.id;

/** Limite de conferências de login por pessoa: quem confere o próprio login usa duas ou três; mais que isso
 * em poucos minutos é varredura da lista de usuários do Sienge. Devolve se pode e o histórico novo (só as
 * conferências dentro da janela). Puro. */
export const SIENGE_USER_CHECK_LIMIT = { max: 10, windowMs: 10 * 60 * 1000 };
export function takeSiengeUserCheck(history: readonly number[], now: number, limit = SIENGE_USER_CHECK_LIMIT) {
  const recent = history.filter(at => now - at < limit.windowMs);
  if (recent.length >= limit.max) return { allowed: false, history: recent };
  return { allowed: true, history: [...recent, now] };
}

export type SiengeUserState = 'invalid' | 'not_found' | 'inactive' | 'found';
export interface SiengeUserCheck {
  code: string;
  state: SiengeUserState;
  message: string;
  /** Nome (ou e-mail) do dono do login, para a pessoa confirmar que é ela. Só quando `found`. */
  name?: string;
}

/** O que a tela diz depois de procurar o login, decidido num só lugar (como no formulário de compras, 05/09):
 * "não existe" e "desativado" nunca viram a mesma frase, porque um se resolve criando o acesso e o outro
 * reativando; e o encontrado mostra o NOME do dono, porque ligar o login de outra pessoa assinaria os diários
 * no nome dela sem erro em lugar nenhum. Sem nome no cadastro, mostra o e-mail mascarado ("y***@atr.com.br"):
 * basta para a própria pessoa se reconhecer e não entrega o e-mail de outra. Puro. */
export function describeSiengeUser(typed: unknown, user: SiengeUser | null): SiengeUserCheck {
  const code = normalizeSiengeUserCode(typed);
  if (!isSiengeUserCodeFormat(code))
    return { code, state: 'invalid', message: 'Digite o seu usuário do Sienge, sem espaços. Por exemplo: MARIA.SILVA.' };
  if (!user)
    return {
      code,
      state: 'not_found',
      message:
        'Não encontramos esse usuário no Sienge. Confira se digitou certo. Se o seu acesso acabou de ser criado, use "Verificar de novo".',
    };
  if (!user.active)
    return {
      code,
      state: 'inactive',
      message: `O usuário ${user.id} existe no Sienge, mas está desativado. Fale com quem cuida do seu acesso e depois use "Verificar de novo".`,
    };
  const name = ownerLabel(user);
  return { code, state: 'found', name, message: `Encontramos ${user.id} no Sienge. Confirme que é você: ${name}.` };
}

/** Os usuários ativos do Sienge que parecem ser da pessoa, o mais provável primeiro (no máximo 3), com o
 * nome do dono para o "Sou eu". O mesmo e-mail é certeza e vem antes de tudo. Sem ele, o login do Sienge
 * costuma ser NOME.SOBRENOME ("JENNEFER.SIATKOVSKI"): exige que a primeira parte seja o primeiro nome da
 * pessoa ou a primeira parte do e-mail ("jonatan.engenharia@" acha "JONATAN.SILVA", mesmo com o nome
 * cadastrado como "Jonatam"), e cada outra parte que também bate soma pontos. Puro. */
export function matchSiengeUsers(
  person: { name: string; email?: string | null },
  users: readonly SiengeUser[],
): { code: string; name: string }[] {
  const email = (person.email ?? '').trim().toLowerCase();
  const nameTokens = tokens(person.name);
  const emailTokens = tokens(email.split('@')[0] ?? '');
  const firsts = new Set([nameTokens[0], emailTokens[0]].filter(Boolean));
  const all = new Set([...nameTokens, ...emailTokens]);
  return users
    .filter(user => user.active)
    .map(user => {
      if (email && user.email.toLowerCase() === email) return { user, score: 100 };
      const parts = tokens(user.id);
      if (!parts.length || !firsts.has(parts[0])) return null;
      return { user, score: 2 + parts.slice(1).filter(part => all.has(part)).length };
    })
    .filter((item): item is { user: SiengeUser; score: number } => item !== null)
    .sort((a, b) => b.score - a.score || a.user.id.localeCompare(b.user.id))
    .slice(0, 3)
    .map(({ user }) => ({ code: user.id, name: ownerLabel(user) }));
}
