import { cleanHeadcountName, headcountKey, isOwnCompany } from './headcount';

/** Lista de presença com a documentação (03/12/2026, Histograma 2.2, fase 1). O almoxarife marca quem está na obra
 * no turno; a marca de cada pessoa vem do portal de documentação (app SST do Hub de Engenharia, lido pela consulta
 * `sst_colaboradores_obra` da `fvs-consulta-obra360`); ele copia a mensagem pronta e cola no grupo da obra. O e-mail
 * à responsável de SST sai só quando alguém que não está liberado aparece como liberado: pela marca trocada à mão na
 * tela ou pelo texto mexido no grupo (a VM lê o grupo e manda o texto ao Obra 360). Tudo aqui é puro: as regras
 * rodam no servidor, no navegador e nos testes. Modelo aprovado: https://claude.ai/artifact/StV5bWuoVWtXPw5HQyNeNY */

// ─── Turno e marcas ─────────────────────────────────────────────────────────────

/** "Aviso da lista de presença" (03/12/2026, decisão C): quem recebe, com a obra, o e-mail de liberado indevido. É uma
 * permissão-aviso da grade de acessos, como o "Aviso de embargo": não abre tela e o admin não a tem só por ser admin. */
export const PRESENCE_NOTICE_PERMISSION = 'presenca-aviso';

export const PRESENCE_SHIFTS = ['manha', 'tarde'] as const;
export type PresenceShift = (typeof PRESENCE_SHIFTS)[number];
export const SHIFT_LABEL: Record<PresenceShift, string> = { manha: 'Manhã', tarde: 'Tarde' };
export const isPresenceShift = (value: unknown): value is PresenceShift => value === 'manha' || value === 'tarde';

/** As marcas da responsável de SST (mensagem de 02/12/2026 no grupo da Mozine). `sem_cadastro` é o ❌ de quem não está
 * no portal (avulso). */
export const PRESENCE_MARKS = ['liberado', 'ressalva', 'bloqueado', 'falta_integracao', 'sem_cadastro'] as const;
export type PresenceMark = (typeof PRESENCE_MARKS)[number];
export const isPresenceMark = (value: unknown): value is PresenceMark => PRESENCE_MARKS.includes(value as PresenceMark);
/** As marcas que o almoxarife pode pôr à mão (regra 7). "Sem cadastro" é do sistema. */
export const MANUAL_MARKS = ['liberado', 'ressalva', 'bloqueado', 'falta_integracao'] as const satisfies readonly PresenceMark[];

export const MARK_EMOJI: Record<PresenceMark, string> = {
  liberado: '✅',
  ressalva: '⭕',
  bloqueado: '❌',
  falta_integracao: '🟡',
  sem_cadastro: '❌',
};
export const MARK_LABEL: Record<PresenceMark, string> = {
  liberado: 'Liberado',
  ressalva: 'Liberado com ressalva',
  bloqueado: 'Bloqueado',
  falta_integracao: 'Falta integração',
  sem_cadastro: 'Sem cadastro no portal',
};
export const HAND = '✋';
/** Pode trabalhar: ✅ e ⭕. A regra do e-mail (decisão B de 03/12/2026) é "alguém que não está liberado aparece como
 * liberado": de ❌ ou 🟡 para ✅ ou ⭕. */
export const isCleared = (mark: PresenceMark) => mark === 'liberado' || mark === 'ressalva';

export const PRESENCE_LIMITS = { name: 80, role: 60, company: 80, reason: 200, entries: 400 } as const;

// ─── Portal de documentação ─────────────────────────────────────────────────────

/** Um documento pendente, como a consulta `sst_colaboradores_obra` devolve. */
export interface SstPending {
  documento: string;
  codigo: string;
  /** em_dia | vencendo | vencido | ausente | indeterminado */
  status: string;
  /** aprovado | aprovado_com_ressalva | ressalva_vencida | reprovado | aguardando_avaliacao | nova_coleta | null */
  avaliacao: string | null;
  vencimento: string | null;
  prazo_correcao: string | null;
}

/** Uma linha da consulta `sst_colaboradores_obra` (pedida ao Thiago em 03/12/2026): um funcionário alocado na obra,
 * sem CPF. */
export interface SstWorkerRow {
  colaborador_id: string;
  nome: string;
  empreiteiro_id: string;
  razao_social: string;
  cnpj: string | null;
  funcao: string | null;
  pior_status_fora_integracao: string | null;
  reprovado: number | null;
  ressalva_vencida: number | null;
  com_ressalva: number | null;
  integrado_na_obra: boolean;
  pendencias: SstPending[] | null;
}

/** O funcionário do portal como a tela usa. `company` é o nome da empresa no histograma da obra (o cadastro de
 * empreiteiros, ou "ATR" para a mão de obra própria); `portalCompany`, a razão social do portal. */
export interface PortalWorker {
  id: string;
  name: string;
  companyId: string;
  company: string;
  portalCompany: string;
  role: string;
  mark: PresenceMark;
  reason: string;
}

const BLOCKING_STATUS = new Set(['vencido', 'ausente', 'indeterminado']);

/** A marca do portal (regra 5 do modelo), conferida em 03/12/2026 contra as 11 correções da responsável de SST no
 * Blentt de 02/12: ❌ com documento vencido, ausente ou sem avaliação, reprovado ou com ressalva vencida; senão 🟡 se só
 * falta a integração desta obra; senão ⭕ com ressalva no prazo; senão ✅. */
export function portalMark(row: SstWorkerRow): PresenceMark {
  if (
    (row.pior_status_fora_integracao && BLOCKING_STATUS.has(row.pior_status_fora_integracao)) ||
    (row.reprovado ?? 0) > 0 ||
    (row.ressalva_vencida ?? 0) > 0
  )
    return 'bloqueado';
  if (!row.integrado_na_obra) return 'falta_integracao';
  if ((row.com_ressalva ?? 0) > 0) return 'ressalva';
  return 'liberado';
}

/** Nomes curtos dos documentos, como a responsável de SST escreve ("Vacina pendente", "E-social pendente"). */
const DOCUMENT_SHORT: Record<string, string> = {
  ASO: 'ASO',
  VACINA_ANTITETANICA: 'Vacina',
  ESOCIAL: 'E-social',
  NR06_EPI: 'Ficha de EPI',
  FICHA_REGISTRO: 'Ficha de registro',
  CNH_IDENTIDADE: 'Documento de identidade',
  INTEGRACAO: 'Integração',
  ORDEM_SERVICO: 'Ordem de serviço',
  OS_INTEGRACAO: 'Ordem de serviço',
  CARTAO_CNPJ: 'Cartão CNPJ',
  CONTRATO_EMPREITEIRO: 'Contrato com a ATR',
  OPCAO_VT: 'Opção por VT',
  PGR: 'PGR',
  PCMAT_PGRTC: 'PGR',
  PCMSO: 'PCMSO',
  LTCAT: 'LTCAT',
  CIPA: 'NR 05 (CIPA)',
  NR05: 'NR 05 (CIPA)',
};

export function documentShortName(pending: Pick<SstPending, 'codigo' | 'documento'>): string {
  const known = DOCUMENT_SHORT[pending.codigo];
  if (known) return known;
  const nr = /^NR\s?0?(\d{1,2})\b/i.exec(pending.documento.trim());
  if (nr) return `NR ${nr[1].padStart(2, '0')}`;
  return sentenceCase(pending.documento);
}

/** "AAAA-MM-DD" → "dd/mm/aaaa"; vazio fica vazio. */
export function brDate(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}
const brDayMonth = (iso: string | null | undefined) => brDate(iso).slice(0, 5);

function pendingText(p: SstPending): string | null {
  const doc = documentShortName(p);
  if (p.avaliacao === 'reprovado') return `${doc} reprovado`;
  if (p.avaliacao === 'ressalva_vencida')
    return p.prazo_correcao ? `${doc} com ressalva vencida em ${brDate(p.prazo_correcao)}` : `${doc} com ressalva vencida`;
  if (p.status === 'vencido') return p.vencimento ? `${doc} vencido em ${brDate(p.vencimento)}` : `${doc} vencido`;
  if (p.status === 'ausente') return `${doc} pendente`;
  if (p.status === 'indeterminado' || p.avaliacao === 'aguardando_avaliacao') return `${doc} aguardando avaliação`;
  return null;
}

/** O motivo que acompanha a marca, como a responsável de SST escreve: os documentos que bloqueiam (sem a integração), a
 * integração que falta, ou a ressalva com o prazo. Liberado não tem motivo. */
export function portalReason(row: SstWorkerRow, mark: PresenceMark = portalMark(row)): string {
  const pendencias = row.pendencias ?? [];
  const isIntegration = (p: SstPending) => p.codigo === 'INTEGRACAO';
  if (mark === 'bloqueado') {
    const texts = pendencias
      .filter(p => !isIntegration(p))
      .filter(p => BLOCKING_STATUS.has(p.status) || p.avaliacao === 'reprovado' || p.avaliacao === 'ressalva_vencida')
      .map(pendingText)
      .filter((text): text is string => !!text);
    if (!row.integrado_na_obra) texts.push('integração pendente');
    return unique(texts).join('; ') || 'documentação pendente no portal';
  }
  if (mark === 'falta_integracao') return 'integração pendente';
  if (mark === 'ressalva') {
    const texts = pendencias
      .filter(p => p.avaliacao === 'aprovado_com_ressalva')
      .map(p =>
        p.prazo_correcao
          ? `${documentShortName(p)} com ressalva até ${brDayMonth(p.prazo_correcao)}`
          : `${documentShortName(p)} com ressalva`,
      );
    return unique(texts).join('; ') || 'liberado com ressalva';
  }
  return '';
}

export function toPortalWorker(row: SstWorkerRow, registeredCompanies: readonly string[]): PortalWorker {
  const mark = portalMark(row);
  return {
    id: row.colaborador_id,
    name: displayName(row.nome),
    companyId: row.empreiteiro_id,
    company: histogramCompany(row.razao_social, registeredCompanies),
    portalCompany: cleanHeadcountName(row.razao_social),
    role: row.funcao ? sentenceCase(row.funcao) : '',
    mark,
    reason: portalReason(row, mark),
  };
}

// ─── Grafia ─────────────────────────────────────────────────────────────────────

const PARTICLES = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'del', 'la', 'los', 'las']);

/** "ARIEL CAPOTE MALAGON" → "Ariel Capote Malagon"; "joão DA silva" → "João da Silva". */
export function displayName(text: string): string {
  return cleanHeadcountName(text)
    .toLocaleLowerCase('pt-BR')
    .split(' ')
    .map((word, at) => (at > 0 && PARTICLES.has(word) ? word : capitalize(word)))
    .join(' ');
}
const capitalize = (word: string) => word.replace(/^(\p{L})/u, letter => letter.toLocaleUpperCase('pt-BR'));
/** "PEDREIRO" → "Pedreiro"; "Eng. residente" fica. Texto já com minúsculas é mantido. */
export function sentenceCase(text: string): string {
  const clean = cleanHeadcountName(text);
  if (clean !== clean.toLocaleUpperCase('pt-BR')) return clean;
  return capitalize(clean.toLocaleLowerCase('pt-BR'));
}
const unique = (list: string[]) => [...new Set(list)];

/** Chave de comparação de nomes: sem acento, caixa, pontuação nem espaço sobrando. */
export const looseKey = (text: string) =>
  headcountKey(text)
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const COMPANY_NOISE = new Set([
  'ltda',
  'eireli',
  'me',
  'epp',
  'mei',
  'sa',
  's',
  'a',
  'cia',
  'e',
  'de',
  'da',
  'do',
  'das',
  'dos',
  'comercio',
  'construcao',
  'construcoes',
  'civil',
  'servicos',
  'servico',
  'instalacoes',
  'material',
  'materiais',
  'pj',
]);
const companyTokens = (text: string) =>
  looseKey(text)
    .split(' ')
    .filter(token => token && !COMPANY_NOISE.has(token));
const compact = (tokens: readonly string[]) => tokens.join('');

/** Distância de edição (Levenshtein), para "PAROLIM" × "PAROLIN" e "Cabote" × "Capote". */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++)
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    previous = current;
  }
  return previous[b.length];
}

/** As duas grafias são da mesma empresa? "GMO CONSTRUCAO CIVIL EIRELI" = "GMO"; "S M MARTINS LTDA" = "SM MARTINS";
 * "Comercio e Aplicação de Gesso Minas Ltda" = "GESSO MINAS"; "CALHAS PAROLIM" = "CALHAS PAROLIN";
 * "Metaltemper - Esquadrias de Alumínio Ltda" = "METALTEMPER". */
export function sameCompany(a: string, b: string): boolean {
  const ta = companyTokens(a);
  const tb = companyTokens(b);
  if (!ta.length || !tb.length) return false;
  const ca = compact(ta);
  const cb = compact(tb);
  if (ca === cb) return true;
  const [short, long] = ca.length <= cb.length ? [ca, cb] : [cb, ca];
  if (short.length >= 4 && long.includes(short)) return true;
  if (short.length >= 6 && editDistance(ca, cb) <= 1) return true;
  if (ta[0].length >= 4 && ta[0] === tb[0]) return true;
  return false;
}

/** Empresa da ATR ("ATR", "ATR MOZINE", "ATR INCORPORADORA"): vira "ATR" no histograma e vem primeiro na lista. */
export const isAtr = (company: string) => isOwnCompany(company) || /^atr\b/.test(looseKey(company));

/** A empresa da pessoa no histograma da obra: "ATR" para a mão de obra própria ("ATR MOZINE", "ATR BLT"), o nome do
 * cadastro de empreiteiros que corresponde à razão social do portal, ou a razão social limpa. */
export function histogramCompany(portalCompany: string, registeredCompanies: readonly string[]): string {
  if (isAtr(portalCompany)) return 'ATR';
  const found = registeredCompanies.filter(name => sameCompany(portalCompany, name));
  if (found.length === 1) return found[0];
  if (found.length > 1) {
    const exact = found.find(name => compact(companyTokens(name)) === compact(companyTokens(portalCompany)));
    if (exact) return exact;
  }
  return cleanHeadcountName(portalCompany);
}

// ─── A lista ────────────────────────────────────────────────────────────────────

export interface PresenceManual {
  mark: PresenceMark;
  reason: string;
  by: string;
  byName: string;
  at: string;
}

/** Uma pessoa na lista. `portalMark`/`portalReason` são os da última leitura do portal (avulso: sem cadastro);
 * `manual`, a marca trocada à mão (regra 7). */
export interface PresenceEntry {
  key: string;
  source: 'portal' | 'avulso';
  workerId: string | null;
  name: string;
  company: string;
  portalCompany: string | null;
  role: string;
  portalMark: PresenceMark;
  portalReason: string;
  manual: PresenceManual | null;
}

export const entryMark = (entry: Pick<PresenceEntry, 'manual' | 'portalMark'>): PresenceMark => entry.manual?.mark ?? entry.portalMark;
export const portalEntryKey = (workerId: string) => `p:${workerId}`;

export function entryFromWorker(worker: PortalWorker, role?: string): PresenceEntry {
  return {
    key: portalEntryKey(worker.id),
    source: 'portal',
    workerId: worker.id,
    name: worker.name,
    company: worker.company,
    portalCompany: worker.portalCompany,
    role: cleanHeadcountName(role ?? '') || worker.role,
    portalMark: worker.mark,
    portalReason: worker.reason,
    manual: null,
  };
}

export function avulsoEntry(input: { id: string; name: string; company: string; role: string }): PresenceEntry {
  return {
    key: `a:${input.id}`,
    source: 'avulso',
    workerId: null,
    name: displayName(input.name),
    company: cleanHeadcountName(input.company),
    portalCompany: null,
    role: cleanHeadcountName(input.role),
    portalMark: 'sem_cadastro',
    portalReason: 'sem cadastro no portal',
    manual: null,
  };
}

/** Atualiza as marcas do portal pela leitura nova, sem mexer na marca à mão nem na função escolhida. Quem saiu do
 * portal (desalocado) vira sem cadastro. */
export function refreshFromPortal(entries: readonly PresenceEntry[], workers: readonly PortalWorker[]): PresenceEntry[] {
  const byId = new Map(workers.map(worker => [worker.id, worker]));
  return entries.map(entry => {
    if (entry.source !== 'portal' || !entry.workerId) return entry;
    const worker = byId.get(entry.workerId);
    if (!worker) return { ...entry, portalMark: 'sem_cadastro', portalReason: 'não está mais alocado na obra no portal' };
    return {
      ...entry,
      name: worker.name,
      company: worker.company,
      portalCompany: worker.portalCompany,
      portalMark: worker.mark,
      portalReason: worker.reason,
    };
  });
}

export interface PresenceTotals {
  present: number;
  liberado: number;
  ressalva: number;
  bloqueado: number;
  falta_integracao: number;
  manual: number;
}
export function presenceTotals(entries: readonly PresenceEntry[]): PresenceTotals {
  const totals: PresenceTotals = { present: entries.length, liberado: 0, ressalva: 0, bloqueado: 0, falta_integracao: 0, manual: 0 };
  for (const entry of entries) {
    const mark = entryMark(entry);
    if (mark === 'sem_cadastro' || mark === 'bloqueado') totals.bloqueado += 1;
    else totals[mark] += 1;
    if (entry.manual) totals.manual += 1;
  }
  return totals;
}

/** Quem está ❌ (bloqueado ou sem cadastro) pela marca que vale. */
export const blockedEntries = (entries: readonly PresenceEntry[]): PresenceEntry[] =>
  entries.filter(entry => {
    const mark = entryMark(entry);
    return mark === 'bloqueado' || mark === 'sem_cadastro';
  });

/** As empresas na ordem da mensagem: ATR primeiro, as outras na ordem em que entraram na lista. */
export function groupByCompany(entries: readonly PresenceEntry[]): { company: string; entries: PresenceEntry[] }[] {
  const groups = new Map<string, { company: string; entries: PresenceEntry[] }>();
  for (const entry of entries) {
    const key = headcountKey(entry.company) || '—';
    const group = groups.get(key) ?? { company: entry.company || 'Sem empresa', entries: [] };
    group.entries.push(entry);
    groups.set(key, group);
  }
  const list = [...groups.values()];
  return [...list.filter(group => isAtr(group.company)), ...list.filter(group => !isAtr(group.company))];
}

// ─── Mensagem do grupo ──────────────────────────────────────────────────────────

/** "MZN-0312-M": a obra, o dia e o turno. Vai no rodapé para a VM achar a lista do Obra 360 (regra 13). */
export function presenceCode(workCode: string, day: string, shift: PresenceShift): string {
  const [, month, date] = day.split('-');
  return `${looseKey(workCode).replace(/ /g, '').toUpperCase()}-${date}${month}-${shift === 'manha' ? 'M' : 'T'}`;
}
export const PRESENCE_CODE_PATTERN = /\b([A-Z0-9]{2,6})-(\d{2})(\d{2})-([MT])\b/;
export function parsePresenceCode(
  text: string,
): { code: string; workCode: string; day: number; month: number; shift: PresenceShift } | null {
  const m = PRESENCE_CODE_PATTERN.exec(text);
  if (!m) return null;
  return { code: m[0], workCode: m[1], day: Number(m[2]), month: Number(m[3]), shift: m[4] === 'M' ? 'manha' : 'tarde' };
}

/** "07:52" no fuso de Brasília. */
export function brasiliaTime(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hour12: false }).format(
    new Date(iso),
  );
}

const lowerFirst = (text: string) => text.replace(/^(\p{Lu})(?=\p{Ll})/u, letter => letter.toLocaleLowerCase('pt-BR'));

function messageLine(entry: PresenceEntry, at: number): string {
  const mark = entryMark(entry);
  const role = entry.role ? ` (${entry.role})` : '';
  let suffix = '';
  if (entry.manual) suffix = ` ${HAND} marcado à mão: ${entry.manual.reason}`;
  else if (mark !== 'liberado' && entry.portalReason) suffix = ` ${lowerFirst(entry.portalReason)}`;
  return `${at} - ${entry.name}${role} ${MARK_EMOJI[mark]}${suffix}`;
}

/** O que mudou desde a última cópia (regra 10): quem entrou, quem saiu e quem trocou de marca. */
export function presenceChanges(previous: readonly PresenceEntry[], current: readonly PresenceEntry[]): string[] {
  const before = new Map(previous.map(entry => [entry.key, entry]));
  const now = new Map(current.map(entry => [entry.key, entry]));
  const entered = current.filter(entry => !before.has(entry.key)).map(entry => entry.name);
  const left = previous.filter(entry => !now.has(entry.key)).map(entry => entry.name);
  const changed = current
    .filter(entry => before.has(entry.key) && MARK_EMOJI[entryMark(before.get(entry.key)!)] !== MARK_EMOJI[entryMark(entry)])
    .map(entry => `${entry.name} ${MARK_EMOJI[entryMark(before.get(entry.key)!)]} → ${MARK_EMOJI[entryMark(entry)]}`);
  const parts: string[] = [];
  if (entered.length) parts.push(`entrou: ${entered.join(', ')}`);
  if (left.length) parts.push(`saiu: ${left.join(', ')}`);
  if (changed.length) parts.push(`marca: ${changed.join(', ')}`);
  return parts;
}

export interface PresenceMessageInput {
  workName: string;
  day: string;
  shift: PresenceShift;
  authorName: string;
  entries: readonly PresenceEntry[];
  /** Hora da leitura do portal (ISO). */
  readAt: string | null;
  code: string;
  /** As pessoas da última cópia desta lista: a mensagem sai como "corrigida", com o que mudou no topo. */
  previous?: readonly PresenceEntry[] | null;
}

/** A mensagem que o almoxarife copia e cola no grupo (regra 8), no formato do modelo aprovado. Texto do WhatsApp:
 * negrito com asteriscos. */
export function presenceMessage(input: PresenceMessageInput): string {
  const totals = presenceTotals(input.entries);
  const corrected = !!input.previous;
  const firstName = cleanHeadcountName(input.authorName).split(' ')[0] || input.authorName;
  const lines: string[] = [
    `📋 *Lista de presença${corrected ? ' corrigida' : ''} · ${input.workName}*`,
    `*${brDate(input.day)} · ${SHIFT_LABEL[input.shift]}* (montada por ${firstName})`,
  ];
  if (input.previous) {
    const changes = presenceChanges(input.previous, input.entries);
    if (changes.length) lines.push(`Mudou: ${changes.join('; ')}`);
  }
  lines.push(
    `Presentes: ${totals.present} · ✅ ${totals.liberado} · ⭕ ${totals.ressalva} · ❌ ${totals.bloqueado} · 🟡 ${totals.falta_integracao}`,
  );
  for (const group of groupByCompany(input.entries)) {
    lines.push('', `*${group.company}*`);
    group.entries.forEach((entry, at) => lines.push(messageLine(entry, at + 1)));
  }
  lines.push(
    '',
    `✅ Liberado · ⭕ Liberado com ressalva · ❌ Bloqueado: aguardar no refeitório · 🟡 Falta integração${totals.manual ? ` · ${HAND} marcado à mão pelo almoxarife` : ''}`,
    `${input.readAt ? `Marcas do portal de documentação às ${brasiliaTime(input.readAt)}. ` : 'Portal de documentação não lido: marcas sem conferência. '}Gerado pelo Obra 360 · ${input.code}`,
  );
  return lines.join('\n');
}

// ─── E-mail (decisão B) ─────────────────────────────────────────────────────────

/** Alguém que não está liberado e aparece como liberado. `origin`: na tela (marca à mão) ou no grupo (texto mexido no
 * WhatsApp, lista sem passar pelo módulo). */
export interface PresenceFlag {
  key: string;
  name: string;
  company: string;
  role: string;
  /** A marca que vale: a do portal (ou do Obra 360, para o grupo). `null` = pessoa não achada no portal. */
  expectedMark: PresenceMark | null;
  expectedReason: string;
  shownMark: PresenceMark;
  /** Motivo escrito pelo almoxarife (tela) ou explicação da conferência (grupo). */
  note: string;
  origin: 'tela' | 'grupo';
  kind: 'liberado_indevido' | 'nao_encontrado' | 'ambiguo';
}

/** A assinatura de uma marca à mão: a mesma troca, com o mesmo motivo, não gera e-mail duas vezes (regra 9). */
export const manualSignature = (entry: PresenceEntry) =>
  entry.manual ? `${entry.key}|${entry.portalMark}|${entry.manual.mark}|${looseKey(entry.manual.reason)}` : '';

/** As marcas à mão que liberam quem o portal não libera, ainda não avisadas. */
export function manualFlags(
  entries: readonly PresenceEntry[],
  alreadyFlagged: ReadonlySet<string>,
): { flags: PresenceFlag[]; signatures: string[] } {
  const picked = entries.filter(
    entry => entry.manual && isCleared(entry.manual.mark) && !isCleared(entry.portalMark) && !alreadyFlagged.has(manualSignature(entry)),
  );
  return {
    flags: picked.map(entry => ({
      key: entry.key,
      name: entry.name,
      company: entry.company,
      role: entry.role,
      expectedMark: entry.portalMark,
      expectedReason: entry.portalReason,
      shownMark: entry.manual!.mark,
      note: entry.manual!.reason,
      origin: 'tela',
      kind: 'liberado_indevido',
    })),
    signatures: picked.map(manualSignature),
  };
}

// ─── Histograma (decisão A) ─────────────────────────────────────────────────────

export const NO_ROLE = 'Sem função';

/** As linhas da Folha do dia que a lista gera: empresa × função × quantidade. Os bloqueados contam (estão na obra,
 * esperando no refeitório; decisão de 03/12/2026). */
export function headcountLinesFromList(entries: readonly PresenceEntry[]): { company: string; role: string; quantity: number }[] {
  const lines = new Map<string, { company: string; role: string; quantity: number }>();
  for (const entry of entries) {
    const company = cleanHeadcountName(entry.company) || 'Sem empresa';
    const role = cleanHeadcountName(entry.role) || NO_ROLE;
    const key = `${headcountKey(company)}|${headcountKey(role)}`;
    const line = lines.get(key) ?? { company, role, quantity: 0 };
    line.quantity += 1;
    lines.set(key, line);
  }
  return [...lines.values()];
}

// ─── Lista postada no grupo (regra 13) ──────────────────────────────────────────

export interface GroupListLine {
  company: string;
  name: string;
  role: string | null;
  mark: PresenceMark | null;
  hand: boolean;
}
export interface ParsedGroupList {
  code: string | null;
  lines: GroupListLine[];
}

const EMOJI_MARK: [RegExp, PresenceMark][] = [
  [/✅|✔️|✔|☑️|☑/u, 'liberado'],
  [/⭕/u, 'ressalva'],
  [/❌|✖️/u, 'bloqueado'],
  [/🟡/u, 'falta_integracao'],
];
const ANY_MARK = /✅|✔️|✔|☑️|☑|⭕|❌|✖️|🟡/gu;

function lineMark(line: string): PresenceMark | null {
  // A marca da pessoa é a última da linha ("Rafael ✅ ✋ marcado à mão").
  const all = [...line.matchAll(ANY_MARK)];
  const last = all.at(-1)?.[0];
  if (!last) return null;
  return EMOJI_MARK.find(([pattern]) => pattern.test(last))?.[1] ?? null;
}

const SKIP_LINE = /lista de presen|^presentes?\b|^segue\b|^marcas do portal|^gerado pelo|^mudou:|documenta[cç][aã]o do funcion|->|→/i;
/** Linha sem número que não é pessoa, mesmo com marca ("Bom dia ✅"). */
const NOT_PERSON = /^(bom dia|boa tarde|boa noite|ok\b|obrigad|total|efetivo|equipe\b)/i;
const titledList = (text: string) => /lista de presen/.test(headcountKey(text));

/** Lê uma lista de presença colada no grupo: a gerada pelo Obra 360 e as digitadas como hoje ("1 - Silvio
 * (Almoxarife) ✅", empresa em negrito). Linhas de motivo ("- vacina pendente"), legenda e cabeçalho ficam de fora.
 * Na mensagem que se diz "lista de presença", vale também a linha sem número com marca, como o Tauá escreve
 * ("Silvio Almoxarife ☑️"; informado pela VM em 03/12/2026); fora dela só a linha numerada conta, para que um recado
 * comum com ✅ não vire lista. */
export function parseGroupList(text: string): ParsedGroupList {
  const code = parsePresenceCode(text)?.code ?? null;
  const loose = titledList(text);
  const lines: GroupListLine[] = [];
  let company = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line || line.startsWith('-')) continue;
    if (SKIP_LINE.test(line)) continue;
    const bold = /^\*([^*]+)\*$/.exec(line);
    if (bold) {
      if (!/\d{2}\/\d{2}/.test(bold[1])) company = cleanHeadcountName(bold[1]);
      continue;
    }
    // A legenda e o cabeçalho do Obra 360 começam com emoji; a pessoa começa com o número.
    const numbered = /^\d{1,3}\s*[-–.)]*\s*-*\s*(.+)$/u.exec(line);
    let body: string;
    if (numbered) body = numbered[1];
    else if (loose && /^\p{L}/u.test(line) && !NOT_PERSON.test(line) && lineMark(line)) body = line;
    else continue;
    const mark = lineMark(body);
    const hand = body.includes(HAND);
    const beforeMark = body.split(ANY_MARK)[0];
    const role = /\(([^)]*)\)/.exec(beforeMark)?.[1];
    const name = cleanHeadcountName(beforeMark.replace(/\([^)]*\)/g, ' ').replace(/[*_~]/g, ' '));
    // Data ("03/12/2026") e números soltos não são pessoa.
    if (!/\p{L}/u.test(name)) continue;
    lines.push({ company, name, role: role ? cleanHeadcountName(role) : null, mark, hand });
  }
  return { code, lines };
}

/** Parece lista de presença? (a mesma conta que a VM faz antes de mandar o texto ao Obra 360) */
export function looksLikePresenceList(text: string): boolean {
  if (titledList(text)) return true;
  return parseGroupList(text).lines.filter(line => line.mark).length >= 5;
}

const nameTokens = (text: string) =>
  looseKey(text)
    .split(' ')
    .filter(token => token && !PARTICLES.has(token));

function tokenMatches(groupToken: string, portalToken: string): boolean {
  if (groupToken === portalToken) return true;
  if (groupToken.length === 1) return portalToken.startsWith(groupToken);
  if (groupToken.length >= 4 && portalToken.length >= 4 && editDistance(groupToken, portalToken) <= 1) return true;
  return false;
}

/** O nome do grupo ("Ariel Cabote", "Gustavo", "Yerinson D mendoza") é desta pessoa do portal ("ARIEL CAPOTE MALAGON")?
 * O primeiro nome precisa bater, e cada outro pedaço precisa bater com algum pedaço do nome do portal. */
export function sameName(groupName: string, portalName: string): boolean {
  const g = nameTokens(groupName);
  const p = nameTokens(portalName);
  if (!g.length || !p.length) return false;
  if (!tokenMatches(g[0], p[0])) return false;
  return g.slice(1).every(token => p.slice(1).some(other => tokenMatches(token, other)));
}

export interface GroupReference {
  key: string;
  name: string;
  company: string;
  portalCompany: string | null;
  role: string;
  mark: PresenceMark;
  reason: string;
}

/** Acha a pessoa da linha entre as referências: primeiro pelo nome exato, depois pelo nome parecido dentro da empresa
 * do cabeçalho, depois na obra inteira. Mais de uma candidata = ambígua. */
export function matchGroupLine(line: GroupListLine, references: readonly GroupReference[]): GroupReference | 'ambiguo' | null {
  const exact = references.filter(ref => looseKey(ref.name) === looseKey(line.name));
  if (exact.length === 1) return exact[0];
  const inCompany = (ref: GroupReference) =>
    !!line.company && (sameCompany(line.company, ref.company) || (!!ref.portalCompany && sameCompany(line.company, ref.portalCompany)));
  const pool = exact.length > 1 ? exact : references;
  const similar = pool.filter(ref => sameName(line.name, ref.name));
  const companyFirst = similar.filter(inCompany);
  if (companyFirst.length === 1) return companyFirst[0];
  if (companyFirst.length > 1) return 'ambiguo';
  if (similar.length === 1) return similar[0];
  if (similar.length > 1) return 'ambiguo';
  return null;
}

/** Confere a lista postada no grupo (regra 13, decisão B): só interessa quem aparece liberado (✅ ou ⭕) sem estar.
 * `references`: com o código do Obra 360, as pessoas da cópia (marca que valia na cópia); sem código, os funcionários
 * do portal. `extra`: os funcionários do portal, para conferir quem foi acrescentado à mão a uma lista com código. */
export function checkGroupList(
  parsed: ParsedGroupList,
  references: readonly GroupReference[],
  extra: readonly GroupReference[] = [],
): PresenceFlag[] {
  const flags: PresenceFlag[] = [];
  for (const line of parsed.lines) {
    if (!line.mark || !isCleared(line.mark)) continue;
    let found = matchGroupLine(line, references);
    if (found === null && extra.length) found = matchGroupLine(line, extra);
    const base = { name: line.name, company: line.company, role: line.role ?? '', shownMark: line.mark, origin: 'grupo' as const };
    if (found === 'ambiguo') {
      const candidates = references.filter(ref => sameName(line.name, ref.name));
      if (candidates.every(ref => isCleared(ref.mark))) continue;
      flags.push({
        ...base,
        key: `g:${looseKey(line.company)}:${looseKey(line.name)}`,
        expectedMark: null,
        expectedReason: '',
        note: `mais de uma pessoa com esse nome no portal (${candidates.map(ref => ref.name).join(', ')}); conferir`,
        kind: 'ambiguo',
      });
    } else if (found === null) {
      flags.push({
        ...base,
        key: `g:${looseKey(line.company)}:${looseKey(line.name)}`,
        expectedMark: null,
        expectedReason: '',
        note: 'não achado no portal pelo nome; conferir',
        kind: 'nao_encontrado',
      });
    } else if (!isCleared(found.mark)) {
      flags.push({
        ...base,
        key: found.key,
        name: found.name,
        company: found.company,
        role: line.role ?? found.role,
        expectedMark: found.mark,
        expectedReason: found.reason,
        note: '',
        kind: 'liberado_indevido',
      });
    }
  }
  return flags;
}

export const referenceFromEntry = (entry: PresenceEntry): GroupReference => ({
  key: entry.key,
  name: entry.name,
  company: entry.company,
  portalCompany: entry.portalCompany,
  role: entry.role,
  mark: entryMark(entry),
  reason: entry.manual ? `${HAND} ${entry.manual.reason}` : entry.portalReason,
});
export const referenceFromWorker = (worker: PortalWorker): GroupReference => ({
  key: portalEntryKey(worker.id),
  name: worker.name,
  company: worker.company,
  portalCompany: worker.portalCompany,
  role: worker.role,
  mark: worker.mark,
  reason: worker.reason,
});

// ─── Contrato da API (/api/histograma/presenca) ─────────────────────────────────

export interface PresenceCopy {
  id: string;
  at: string;
  by: string;
  byName: string;
  code: string;
  message: string;
  corrected: boolean;
  /** Quantos e-mails esta cópia pôs na fila (0 = nenhuma marca à mão nova). */
  emailed: number;
}

/** A lista postada no grupo, como a VM viu, e o resultado da conferência. */
export interface PresenceGroupPost {
  id: string;
  postedAt: string;
  author: string;
  withCode: boolean;
  flags: PresenceFlag[];
  emailed: number;
}

export interface PresenceList {
  id: string;
  workId: string;
  day: string;
  shift: PresenceShift;
  entries: PresenceEntry[];
  portalReadAt: string | null;
  createdBy: string;
  createdByName: string;
  updatedBy: string;
  updatedAt: string;
  copies: PresenceCopy[];
  groupPosts: PresenceGroupPost[];
}

export type PortalRead = { status: 'ok'; readAt: string; workers: PortalWorker[] } | { status: 'unavailable'; message: string };

/** `GET /api/histograma/presenca?workId=&day=&shift=`. `previous`: a última lista antes desta (para "Repetir a lista de
 * ontem"); `lastRoles`: a função mais recente de cada pessoa do portal nas listas da obra (regra 4). */
export type PresenceResponse =
  | {
      available: true;
      canEdit: boolean;
      list: PresenceList | null;
      previous: { day: string; shift: PresenceShift; entries: PresenceEntry[] } | null;
      portal: PortalRead;
      lastRoles: Record<string, string>;
      /** Dias e turnos com lista nos últimos 14 dias, para o calendário marcar. */
      recent: { day: string; shift: PresenceShift; copied: boolean; present: number }[];
    }
  | { available: false };

/** `POST /api/histograma/presenca?workId=`. `save` grava o rascunho inteiro (as marcas do portal o servidor refaz pela
 * leitura dele; a marca à mão ganha autor e hora no servidor). `copy` relê o portal, guarda a cópia, monta a mensagem,
 * manda o e-mail se houver marca à mão nova e preenche a Folha do dia. `discard` apaga o rascunho nunca copiado. */
export type PresenceCommand =
  | { type: 'save'; day: string; shift: PresenceShift; entries: PresenceEntry[]; baseUpdatedAt: string | null }
  | { type: 'copy'; day: string; shift: PresenceShift }
  | { type: 'discard'; day: string; shift: PresenceShift };

export interface PresenceCopyResult {
  list: PresenceList;
  copy: PresenceCopy;
  message: string;
  emailed: number;
  /** Linhas da Folha do dia escritas pela lista (0 = a lista da tarde não mexe quando há a da manhã). */
  headcountLines: number;
}
