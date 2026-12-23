import { getServiceClient } from './client';
import {
  classBatchChange,
  classIdFromName,
  effectiveModules,
  isLastClass,
  normalizeClassIds,
  normalizeClassModules,
  validateClassDescription,
  validateClassName,
  type UserClass,
} from '@/application/user-classes';

/** Classes de usuário (migração 0083): a tabela `user_classes` e a lista `profiles.class_ids`, fora do
 * `commit_planning`, gravadas só por `/api/admin/classes`. Toda gravação que muda as classes de alguém, ou o que uma
 * classe acessa, recalcula `profiles.module_access` das pessoas atingidas (`effectiveModules`): é essa lista que o
 * proxy, as rotas e os e-mails leem. Não mexe em `updated_at` do perfil, como a marca de TST: o `commit_planning`
 * regrava essa coluna a partir do snapshot e não conhece `class_ids`. */

export class UserClassesUnavailableError extends Error {
  constructor() {
    super('Aplique a migração 0083_user_classes.sql no Supabase para usar as classes de usuário.');
    this.name = 'UserClassesUnavailableError';
  }
}
/** Recusa com mensagem para a tela (nome repetido, última classe, classe com membros). */
export class UserClassRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserClassRuleError';
  }
}

type DbError = { code?: string; message?: string } | null;
const missing = (code?: string) => code === '42P01' || code === 'PGRST205' || code === '42703';
function check(error: DbError, action: string) {
  if (!error) return;
  if (missing(error.code)) throw new UserClassesUnavailableError();
  throw new Error(`Não foi possível ${action}: ${error.message ?? error.code ?? 'erro desconhecido'}`);
}

type ClassRow = {
  id: string;
  name: string;
  description: string | null;
  modules: string[] | null;
  position: number;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
};
const toClass = (r: ClassRow): UserClass => ({
  id: r.id,
  name: r.name,
  description: r.description ?? '',
  modules: normalizeClassModules(r.modules ?? []),
  position: r.position,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  ...(r.updated_by ? { updatedBy: r.updated_by } : {}),
});

type ProfileRow = { id: string; role: string; class_ids: string[] | null; module_access: string[] | null };
/** Pessoa regravada: a tela aplica estas listas na hora, sem recarregar o planejamento inteiro (o do admin passa de
 * 15 MB). */
export type ChangedProfile = { id: string; classIds: string[]; modules: string[] };

export async function listUserClasses(): Promise<UserClass[]> {
  const { data, error } = await getServiceClient().from('user_classes').select('*').order('position').order('name');
  check(error, 'ler as classes de usuário');
  return ((data ?? []) as ClassRow[]).map(toClass);
}

async function readProfiles(filter: { ids?: string[]; classId?: string }): Promise<ProfileRow[]> {
  let query = getServiceClient().from('profiles').select('id, role, class_ids, module_access');
  if (filter.ids) query = query.in('id', filter.ids);
  if (filter.classId) query = query.contains('class_ids', [filter.classId]);
  const { data, error } = await query;
  check(error, 'ler os perfis');
  return (data ?? []) as ProfileRow[];
}

/** Grava as classes de cada perfil e a lista de módulos recalculada; só regrava quem muda. Devolve quem mudou. */
async function writeProfiles(rows: ProfileRow[], nextClassIds: Map<string, string[]>, classes: UserClass[]): Promise<ChangedProfile[]> {
  const changed: ChangedProfile[] = [];
  for (const row of rows) {
    const classIds = nextClassIds.get(row.id) ?? normalizeClassIds(row.class_ids ?? [], classes);
    const current = row.module_access ?? [];
    const modules = effectiveModules(classIds, classes, current);
    const sameClasses = classIds.join() === (row.class_ids ?? []).join();
    const sameModules = modules.join() === current.join();
    if (sameClasses && sameModules) continue;
    const { error } = await getServiceClient().from('profiles').update({ class_ids: classIds, module_access: modules }).eq('id', row.id);
    check(error, 'gravar as classes da pessoa');
    changed.push({ id: row.id, classIds, modules });
  }
  return changed;
}

export async function createUserClass(
  input: { name: unknown; description?: unknown; modules?: unknown; copyFrom?: unknown },
  actorId: string,
): Promise<UserClass> {
  const classes = await listUserClasses();
  const source = typeof input.copyFrom === 'string' ? classes.find(c => c.id === input.copyFrom) : undefined;
  if (typeof input.copyFrom === 'string' && !source) throw new UserClassRuleError('Classe de origem não encontrada.');
  const name = ruled(() => validateClassName(input.name, classes));
  const description = ruled(() => validateClassDescription(input.description ?? source?.description ?? ''));
  const modules = normalizeClassModules(input.modules ?? source?.modules ?? []);
  const row = {
    id: classIdFromName(
      name,
      classes.map(c => c.id),
    ),
    name,
    description,
    modules,
    position: Math.max(0, ...classes.map(c => c.position)) + 1,
    updated_by: actorId,
  };
  const { data, error } = await getServiceClient().from('user_classes').insert(row).select('*').single();
  if (error?.code === '23505') throw new UserClassRuleError('Já existe uma classe com esse nome.');
  check(error, 'criar a classe');
  return toClass(data as ClassRow);
}

const ruled = <T>(fn: () => T): T => {
  try {
    return fn();
  } catch (cause) {
    throw new UserClassRuleError((cause as Error).message);
  }
};

/** Salva nome, descrição e módulos de uma classe; com os módulos mudados, recalcula quem tem a classe (regra 8).
 * Devolve a classe gravada e quantas pessoas tiveram o acesso alterado. */
export async function updateUserClass(
  classId: string,
  input: { name?: unknown; description?: unknown; modules?: unknown },
  actorId: string,
): Promise<{ userClass: UserClass; affected: ChangedProfile[] }> {
  const classes = await listUserClasses();
  const current = classes.find(c => c.id === classId);
  if (!current) throw new UserClassRuleError('Classe não encontrada.');
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString(), updated_by: actorId };
  if (input.name !== undefined) patch.name = ruled(() => validateClassName(input.name, classes, classId));
  if (input.description !== undefined) patch.description = ruled(() => validateClassDescription(input.description));
  const modules = input.modules !== undefined ? normalizeClassModules(input.modules) : current.modules;
  if (input.modules !== undefined) patch.modules = modules;
  const { data, error } = await getServiceClient().from('user_classes').update(patch).eq('id', classId).select('*').single();
  if (error?.code === '23505') throw new UserClassRuleError('Já existe uma classe com esse nome.');
  check(error, 'salvar a classe');
  const saved = toClass(data as ClassRow);
  let affected: ChangedProfile[] = [];
  if (modules.join() !== current.modules.join()) {
    const next = classes.map(c => (c.id === classId ? saved : c));
    affected = await writeProfiles(await readProfiles({ classId }), new Map(), next);
  }
  return { userClass: saved, affected };
}

/** Exclui a classe só quando ninguém a tem (regra 9). */
export async function deleteUserClass(classId: string): Promise<void> {
  const members = await readProfiles({ classId });
  if (members.length)
    throw new UserClassRuleError(
      members.length === 1
        ? '1 pessoa ainda tem esta classe. Troque a classe dela antes de excluir.'
        : `${members.length} pessoas ainda têm esta classe. Troque a classe delas antes de excluir.`,
    );
  const { data, error } = await getServiceClient().from('user_classes').delete().eq('id', classId).select('id');
  check(error, 'excluir a classe');
  if (!data?.length) throw new UserClassRuleError('Classe não encontrada.');
}

/** Dá ou tira uma classe de uma pessoa (célula da visão Classes). A última classe de quem não é admin não sai
 * (regra 10). */
export async function setUserClass(userId: string, classId: string, enabled: boolean): Promise<ChangedProfile[]> {
  const classes = await listUserClasses();
  if (!classes.some(c => c.id === classId)) throw new UserClassRuleError('Classe não encontrada.');
  const [row] = await readProfiles({ ids: [userId] });
  if (!row) throw new UserClassRuleError('Usuário não encontrado.');
  const person = { id: row.id, role: row.role, classIds: normalizeClassIds(row.class_ids ?? [], classes) };
  if (!enabled && isLastClass(person, classId))
    throw new UserClassRuleError('Toda pessoa precisa de ao menos uma classe. Dê outra classe antes de retirar esta.');
  const set = new Set(person.classIds);
  if (enabled) set.add(classId);
  else set.delete(classId);
  return writeProfiles([row], new Map([[row.id, normalizeClassIds([...set], classes)]]), classes);
}

/** Troca todas as classes da pessoa de uma vez ("Aplicar" a sugestão de quem está com o acesso anterior). */
export async function replaceUserClasses(userId: string, classIds: unknown): Promise<ChangedProfile[]> {
  const classes = await listUserClasses();
  const ids = normalizeClassIds(classIds, classes);
  const [row] = await readProfiles({ ids: [userId] });
  if (!row) throw new UserClassRuleError('Usuário não encontrado.');
  if (!ids.length && row.role !== 'admin') throw new UserClassRuleError('Escolha ao menos uma classe.');
  return writeProfiles([row], new Map([[row.id, ids]]), classes);
}

/** Classes em lote (regra 12): tudo de uma leitura, só quem muda é regravado; quem ficaria sem classe fica como está. */
export async function setClassesBatch(userIds: string[], classIds: string[], enabled: boolean): Promise<ChangedProfile[]> {
  const classes = await listUserClasses();
  const order = classes.map(c => c.id);
  const ids = classIds.filter(id => order.includes(id));
  if (!ids.length) throw new UserClassRuleError('Escolha ao menos uma classe.');
  const rows = await readProfiles({ ids: [...new Set(userIds)] });
  if (rows.length !== new Set(userIds).size) throw new UserClassRuleError('Usuário não encontrado.');
  const next = new Map<string, string[]>();
  for (const row of rows) {
    const change = classBatchChange(
      { id: row.id, role: row.role, classIds: normalizeClassIds(row.class_ids ?? [], classes) },
      { classIds: ids, enabled },
      order,
    );
    if (change) next.set(row.id, change);
  }
  return writeProfiles(
    rows.filter(r => next.has(r.id)),
    next,
    classes,
  );
}

/** Classes e módulos de um perfil novo (cadastro manual, regra 11): ids válidos e a lista calculada. Sem a 0083, ou
 * sem classe pedida, devolve `null` e o cadastro segue como antes. */
export async function classesForNewProfile(classIds: unknown): Promise<{ class_ids: string[]; module_access: string[] } | null> {
  if (!Array.isArray(classIds) || !classIds.length) return null;
  const classes = await listUserClasses();
  const ids = normalizeClassIds(classIds, classes);
  if (!ids.length) throw new UserClassRuleError('Classe não encontrada.');
  return { class_ids: ids, module_access: effectiveModules(ids, classes, []) };
}
