import {
  existingSpelling,
  HEADCOUNT_LIMITS,
  HEADCOUNT_LIST_ONLY_MESSAGE,
  headcountKey,
  isOwnCompany,
  isRegisteredCompany,
  type HeadcountCommand,
  type HeadcountData,
  type HeadcountEntry,
} from '../../domain/headcount';

/** Regras da aba 7, Histograma (11/11/2026). Mesmo desenho da segurança (`safety-commands.ts`): o comando
 * chega como JSON, `parseHeadcountCommand` confere a forma, `planHeadcountCommand` aplica as regras sobre
 * os dados atuais da obra e devolve só o que gravar. Puro, sem banco: a rota carrega, planeja e aplica.
 * Toda recusa de regra sai como erro com mensagem pronta para o usuário.
 *
 * Desde 04/12/2026 o efetivo entra só pela lista de presença (`presence-commands.ts`, `planHeadcountFill`): os
 * comandos de lançar à mão (`save_entry`, `delete_entry`, `copy_day`) saíram e são recusados com a explicação, para
 * uma aba aberta antes da publicação. Fica só `unify_company`, que corrige o nome da empresa no histórico. */

/** O que um comando grava: linhas completas a inserir e a atualizar, e ids a apagar. */
export interface HeadcountMutation {
  workId: string;
  insert: HeadcountEntry[];
  update: HeadcountEntry[];
  delete: string[];
}

export interface HeadcountContext {
  actorId: string;
  /** Instante ISO da gravação. */
  now: string;
  /** Empresas do cadastro da obra (`registeredCompanies`): é só para elas que `unify_company` leva os lançamentos. */
  registeredCompanies?: readonly string[];
}

/** Montam a lista de presença quem tem o módulo e não é do papel consulta (a rota confere o módulo; aqui, o papel). */
export const canWriteHeadcount = (profile: { role?: string } | null | undefined): boolean => !!profile && profile.role !== 'viewer';

const fail = (message: string): never => {
  throw new Error(message);
};
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, field: string): string => (typeof value === 'string' ? value : fail(`Campo inválido: ${field}.`));
const MANUAL_COMMANDS = new Set(['save_entry', 'delete_entry', 'copy_day']);

export function parseHeadcountCommand(body: unknown): HeadcountCommand {
  if (!isRecord(body)) return fail('Comando inválido.');
  if (body.type === 'unify_company')
    return { type: 'unify_company', workId: text(body.workId, 'workId'), from: text(body.from, 'from'), to: text(body.to, 'to') };
  if (typeof body.type === 'string' && MANUAL_COMMANDS.has(body.type)) return fail(HEADCOUNT_LIST_ONLY_MESSAGE);
  return fail('Comando desconhecido.');
}

/** Aplica as regras de um comando sobre o efetivo atual da obra (`data` é só dela). */
export function planHeadcountCommand(
  data: HeadcountData,
  command: HeadcountCommand,
  ctx: HeadcountContext,
  workId: string,
): HeadcountMutation {
  return planUnifyCompany(data, command, ctx, { workId, insert: [], update: [], delete: [] });
}

/** Leva todos os lançamentos de uma empresa fora do cadastro para uma empresa do cadastro da obra: é o que
 * liga o histórico (que veio da planilha com outros nomes, "JPM INSTALAÇÕES" para o "JPM" do cadastro) ao
 * planejamento. Quando as duas já têm a mesma função no mesmo dia, as quantidades somam numa linha só. */
function planUnifyCompany(
  data: HeadcountData,
  command: HeadcountCommand,
  ctx: HeadcountContext,
  mutation: HeadcountMutation,
): HeadcountMutation {
  const registered = ctx.registeredCompanies ?? [];
  const fromKey = headcountKey(command.from);
  const toKey = headcountKey(command.to);
  if (!fromKey || !toKey) fail('Informe a empresa lançada e a empresa do cadastro.');
  if (fromKey === toKey) fail('Escolha uma empresa do cadastro diferente da lançada.');
  if (isOwnCompany(command.from)) fail('ATR e Takt são mão de obra própria e não são unificadas com empreiteiro.');
  if (isRegisteredCompany(command.from, registered)) fail('Esta empresa já está no cadastro da obra.');
  if (!registered.some(name => headcountKey(name) === toKey))
    fail('A empresa de destino não está no cadastro da obra. Cadastre-a em Configurações e tente de novo.');
  const moving = data.entries.filter(e => headcountKey(e.company) === fromKey);
  if (!moving.length) fail('Esta empresa não tem lançamentos na obra. Recarregue a página.');
  // O destino fica na grafia já lançada, se houver; senão, na do cadastro.
  const target = existingSpelling(command.to, [...data.entries.map(e => e.company), ...registered]);

  const slotKey = (e: Pick<HeadcountEntry, 'workedOn' | 'role'>) => `${e.workedOn}|${headcountKey(e.role)}`;
  const kept = new Map<string, HeadcountEntry>();
  const changed = new Map<string, HeadcountEntry>();
  for (const entry of data.entries) if (headcountKey(entry.company) === toKey) kept.set(slotKey(entry), entry);
  for (const entry of moving) {
    const twin = kept.get(slotKey(entry));
    if (!twin) {
      const moved = { ...entry, company: target, updatedAt: ctx.now };
      kept.set(slotKey(entry), moved);
      changed.set(moved.id, moved);
      continue;
    }
    const quantity = twin.quantity + entry.quantity;
    if (quantity > HEADCOUNT_LIMITS.quantity)
      fail(
        `Em ${entry.workedOn.split('-').reverse().join('/')}, ${entry.role} passaria de ${HEADCOUNT_LIMITS.quantity} pessoas numa linha.`,
      );
    const note = [twin.note, entry.note].filter(Boolean).join(' · ').slice(0, HEADCOUNT_LIMITS.note);
    const merged = { ...twin, quantity, note, updatedAt: ctx.now };
    kept.set(slotKey(entry), merged);
    changed.set(merged.id, merged);
    mutation.delete.push(entry.id);
  }
  mutation.update.push(...changed.values());
  return mutation;
}

/** O mesmo resultado que o banco terá depois da gravação: a tela aplica na hora, sem reler a obra inteira
 * (uma obra de dois anos passa de dez mil linhas). */
export function applyHeadcountMutation(
  entries: readonly HeadcountEntry[],
  mutation: Pick<HeadcountMutation, 'insert' | 'update' | 'delete'>,
): HeadcountEntry[] {
  const removed = new Set(mutation.delete);
  const updated = new Map(mutation.update.map(e => [e.id, e]));
  return [...entries.filter(e => !removed.has(e.id)).map(e => updated.get(e.id) ?? e), ...mutation.insert];
}
