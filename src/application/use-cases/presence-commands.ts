import { cleanHeadcountName, existingSpelling, headcountKey, isIsoDate, type HeadcountEntry } from '../../domain/headcount';
import {
  MANUAL_MARKS,
  PRESENCE_LIMITS,
  avulsoEntry,
  displayName,
  headcountLinesFromList,
  isPresenceShift,
  portalEntryKey,
  type PortalWorker,
  type PresenceCommand,
  type PresenceEntry,
  type PresenceMark,
} from '../../domain/presence';
import type { HeadcountMutation } from './headcount-commands';

/** Regras da API da lista de presença (03/12/2026), puras: validar o comando, refazer o rascunho com as marcas do
 * portal lidas pelo servidor (o navegador não decide marca nenhuma) e planejar o preenchimento da Folha do dia. */

const fail = (message: string): never => {
  throw new Error(message);
};
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const str = (value: unknown) => (typeof value === 'string' ? value : '');

/** Lista de outro dia: até 60 dias para trás (lista esquecida), nunca no futuro. */
export const PRESENCE_BACK_DAYS = 60;

export function parsePresenceCommand(body: unknown, today: string): PresenceCommand {
  if (!isRecord(body)) return fail('Comando inválido.');
  const day = str(body.day);
  if (!isIsoDate(day)) fail('Data inválida.');
  if (day > today) fail('Não dá para montar a lista de um dia que ainda não chegou.');
  const oldest = new Date(`${today}T12:00:00Z`);
  oldest.setUTCDate(oldest.getUTCDate() - PRESENCE_BACK_DAYS);
  if (day < oldest.toISOString().slice(0, 10)) fail(`A lista vale para os últimos ${PRESENCE_BACK_DAYS} dias.`);
  if (!isPresenceShift(body.shift)) fail('Escolha manhã ou tarde.');
  const shift = body.shift as PresenceCommand['shift'];
  switch (body.type) {
    case 'save': {
      if (!Array.isArray(body.entries)) return fail('Lista inválida.');
      if (body.entries.length > PRESENCE_LIMITS.entries) fail(`No máximo ${PRESENCE_LIMITS.entries} pessoas por lista.`);
      const baseUpdatedAt = typeof body.baseUpdatedAt === 'string' ? body.baseUpdatedAt : null;
      return { type: 'save', day, shift, entries: body.entries as PresenceEntry[], baseUpdatedAt };
    }
    case 'copy':
      return { type: 'copy', day, shift };
    case 'discard':
      return { type: 'discard', day, shift };
    default:
      return fail('Comando inválido.');
  }
}

export interface SanitizeContext {
  /** Os funcionários do portal lidos agora; `null` = portal fora do ar (mantém o que já estava gravado). */
  workers: readonly PortalWorker[] | null;
  /** O rascunho gravado antes deste comando. */
  stored: readonly PresenceEntry[];
  actor: { id: string; name: string };
  now: string;
}

const clipText = (value: unknown, max: number) => cleanHeadcountName(str(value)).slice(0, max);

/** Refaz o rascunho mandado pela tela: nome, empresa e marca do portal vêm da leitura do servidor (ou do que já estava
 * gravado, com o portal fora do ar); avulso é sempre sem cadastro; a marca à mão precisa de motivo e ganha autor e
 * hora aqui. Pessoa repetida entra uma vez. */
export function sanitizeEntries(raw: readonly unknown[], ctx: SanitizeContext): PresenceEntry[] {
  const workers = ctx.workers ? new Map(ctx.workers.map(worker => [worker.id, worker])) : null;
  const stored = new Map(ctx.stored.map(entry => [entry.key, entry]));
  const seen = new Set<string>();
  const out: PresenceEntry[] = [];
  for (const item of raw) {
    if (!isRecord(item)) fail('Pessoa inválida na lista.');
    const record = item as Record<string, unknown>;
    const role = clipText(record.role, PRESENCE_LIMITS.role);
    let entry: PresenceEntry;
    if (record.source === 'portal') {
      const workerId = str(record.workerId);
      if (!workerId) fail('Pessoa do portal sem identificação.');
      const key = portalEntryKey(workerId);
      const worker = workers?.get(workerId);
      const before = stored.get(key);
      if (worker)
        entry = {
          key,
          source: 'portal',
          workerId,
          name: worker.name,
          company: worker.company,
          portalCompany: worker.portalCompany,
          role: role || worker.role,
          portalMark: worker.mark,
          portalReason: worker.reason,
          manual: null,
        };
      else if (workers) {
        // Desalocada no portal depois de entrar na lista: fica, como sem cadastro, até o almoxarife tirar.
        const name = before?.name ?? displayName(clipText(record.name, PRESENCE_LIMITS.name));
        if (!name) fail('Pessoa do portal sem nome.');
        entry = {
          key,
          source: 'portal',
          workerId,
          name,
          company: before?.company ?? clipText(record.company, PRESENCE_LIMITS.company),
          portalCompany: before?.portalCompany ?? null,
          role: role || before?.role || '',
          portalMark: 'sem_cadastro',
          portalReason: 'não está mais alocado na obra no portal',
          manual: null,
        };
      } else if (before) entry = { ...before, role: role || before.role, manual: null };
      else return fail('O portal de documentação não respondeu: só dá para acrescentar avulso agora.');
    } else if (record.source === 'avulso') {
      const key = str(record.key);
      if (!/^a:[\w-]{4,60}$/.test(key)) fail('Avulso inválido.');
      const name = clipText(record.name, PRESENCE_LIMITS.name);
      const company = clipText(record.company, PRESENCE_LIMITS.company);
      if (!name) fail('Informe o nome do avulso.');
      if (!company) fail(`Informe a empresa de ${name}.`);
      entry = { ...avulsoEntry({ id: key.slice(2), name, company, role }), key };
    } else return fail('Pessoa inválida na lista.');

    if (seen.has(entry.key)) continue;
    seen.add(entry.key);
    entry.manual = sanitizeManual(record.manual, entry, stored.get(entry.key), ctx);
    out.push(entry);
  }
  return out;
}

function sanitizeManual(
  raw: unknown,
  entry: PresenceEntry,
  before: PresenceEntry | undefined,
  ctx: SanitizeContext,
): PresenceEntry['manual'] {
  if (!isRecord(raw)) return null;
  const mark = raw.mark as PresenceMark;
  if (!(MANUAL_MARKS as readonly string[]).includes(mark)) fail('Marca à mão inválida.');
  const reason = cleanHeadcountName(str(raw.reason));
  if (!reason) fail(`Escreva o motivo da marca à mão de ${entry.name}.`);
  if (reason.length > PRESENCE_LIMITS.reason) fail(`Motivo: até ${PRESENCE_LIMITS.reason} caracteres.`);
  // A mesma troca já gravada mantém quem fez e quando.
  if (before?.manual && before.manual.mark === mark && before.manual.reason === reason) return before.manual;
  return { mark, reason, by: ctx.actor.id, byName: ctx.actor.name, at: ctx.now };
}

/** O preenchimento da Folha do dia (decisão A de 03/12/2026): as linhas da lista (empresa × função × quantidade)
 * reescrevem as mesmas empresa e função do dia, com origem 'lista'. Desde 04/12/2026 a lista é a única entrada do
 * efetivo: o dia fica igual à lista, e sai qualquer outra linha dele (de cópia anterior ou lançada à mão antes da
 * mudança). A grafia segue a que a obra já usa. */
export function planHeadcountFill(input: {
  workId: string;
  day: string;
  entries: readonly PresenceEntry[];
  dayEntries: readonly HeadcountEntry[];
  registeredCompanies: readonly string[];
  knownNames: { companies: readonly string[]; roles: readonly string[] };
  actorId: string;
  now: string;
  newId: () => string;
}): HeadcountMutation & { lines: number } {
  const mutation: HeadcountMutation & { lines: number } = { workId: input.workId, insert: [], update: [], delete: [], lines: 0 };
  const lines = headcountLinesFromList(input.entries);
  const companyNames = [...input.dayEntries.map(e => e.company), ...input.registeredCompanies, ...input.knownNames.companies];
  const roleNames = [...input.dayEntries.map(e => e.role), ...input.knownNames.roles];
  const slotKey = (company: string, role: string) => `${headcountKey(company)}|${headcountKey(role)}`;
  const existing = new Map(input.dayEntries.map(entry => [slotKey(entry.company, entry.role), entry]));
  const written = new Set<string>();
  for (const line of lines) {
    const company = existingSpelling(line.company, companyNames).slice(0, 80);
    const role = existingSpelling(line.role, roleNames).slice(0, 80);
    const key = slotKey(company, role);
    if (written.has(key)) continue;
    written.add(key);
    const quantity = Math.min(line.quantity, 500);
    const current = existing.get(key);
    if (current) {
      if (current.quantity !== quantity || current.origin !== 'lista')
        mutation.update.push({ ...current, quantity, origin: 'lista', updatedAt: input.now });
    } else
      mutation.insert.push({
        id: input.newId(),
        workId: input.workId,
        workedOn: input.day,
        company,
        role,
        quantity,
        note: '',
        origin: 'lista',
        createdBy: input.actorId,
        createdAt: input.now,
        updatedAt: input.now,
      });
    mutation.lines += 1;
  }
  for (const entry of input.dayEntries) if (!written.has(slotKey(entry.company, entry.role))) mutation.delete.push(entry.id);
  return mutation;
}
