import { MODULES, grantableSection, normalizeModules, type ModuleInfo } from './module-access';

/** Classes de usuário (20/12/2026, modelo de 16 regras aprovado pelo usuário: "aprovado, pode implementar"). Uma
 * classe é um conjunto pré-definido de módulos e permissões; o admin a cria em Configurações e dá a cada pessoa ao
 * menos uma. O que a pessoa acessa é a soma das classes dela (regras 1 a 3): não há mais liberação de módulo pessoa a
 * pessoa. Ficam por pessoa o papel (regra 4), as obras (regra 5) e os avisos por e-mail (regra 6), que dizem quem
 * recebe e-mail na obra e não o que a pessoa abre.
 *
 * A lista que o sistema inteiro lê continua sendo `profiles.module_access` (`User.modules`): o proxy, as rotas, os
 * e-mails (`.contains('module_access', …)`) e os agendadores não mudaram. Ela passa a ser calculada: classes da
 * pessoa + os avisos marcados nela (`effectiveModules`). Quem ainda não tem classe fica com o "acesso anterior", a
 * lista de antes da troca, até o admin aplicar uma (regra 14). Funções puras: a rota, a tela e os testes usam as
 * mesmas. */

export interface UserClass {
  id: string;
  name: string;
  description: string;
  /** Seções e permissões da classe (nunca avisos), na ordem do catálogo. */
  modules: string[];
  position: number;
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;
}

/** Os avisos por e-mail: ficam por pessoa, fora das classes (regra 6). */
export const NOTICE_MODULES: readonly ModuleInfo[] = MODULES.filter(m => m.notice);
const NOTICES = new Set(NOTICE_MODULES.map(m => m.section));
export const isNoticeSection = (section: string) => NOTICES.has(section);

/** O que uma classe pode levar: as seções liberadas por pessoa e as permissões que não são aviso, na ordem do
 * catálogo (a mesma da matriz das classes e da visão "Acesso final"). */
export const CLASS_MODULES: readonly ModuleInfo[] = MODULES.filter(m => !m.open && !m.notice && grantableSection(m.section));
const CLASS_SECTIONS = new Set(CLASS_MODULES.map(m => m.section));
export const isClassSection = (section: string) => CLASS_SECTIONS.has(section);

/** Recusa de liberar módulo pessoa a pessoa (comandos `set_module_access` e `set_access_batch`). */
export const CLASS_MODULES_MESSAGE =
  'Os módulos agora vêm das classes de usuário: dê ou tire a classe da pessoa em Configurações (visão Classes). Por pessoa ficam só os avisos por e-mail.';

export const CLASS_NAME_MAX = 60;
export const CLASS_DESCRIPTION_MAX = 240;

/** Lista de módulos gravável numa classe: só o que uma classe pode levar, sem repetição, na ordem do catálogo. */
export function normalizeClassModules(list: unknown): string[] {
  return normalizeModules(list).filter(isClassSection);
}

const textKey = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ').trim();

/** Nome de classe válido: obrigatório, até 60 caracteres e sem repetir outro (sem diferença de acento ou caixa). */
export function validateClassName(name: unknown, classes: readonly Pick<UserClass, 'id' | 'name'>[], selfId?: string): string {
  const value = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim() : '';
  if (!value) throw new Error('Dê um nome à classe.');
  if (value.length > CLASS_NAME_MAX) throw new Error(`O nome da classe tem no máximo ${CLASS_NAME_MAX} caracteres.`);
  if (classes.some(c => c.id !== selfId && textKey(c.name) === textKey(value))) throw new Error('Já existe uma classe com esse nome.');
  return value;
}

export function validateClassDescription(description: unknown): string {
  const value = typeof description === 'string' ? description.replace(/\s+/g, ' ').trim() : '';
  if (value.length > CLASS_DESCRIPTION_MAX) throw new Error(`A descrição tem no máximo ${CLASS_DESCRIPTION_MAX} caracteres.`);
  return value;
}

/** Ids de classe gravados na pessoa que ainda existem, sem repetição, na ordem das classes. */
export function normalizeClassIds(list: unknown, classes: readonly Pick<UserClass, 'id'>[]): string[] {
  const wanted = new Set(Array.isArray(list) ? list.filter((s): s is string => typeof s === 'string') : []);
  return classes.map(c => c.id).filter(id => wanted.has(id));
}

/** Os módulos que a pessoa acessa: a soma das classes dela, mais os avisos marcados nela. Sem classe, a lista
 * atual (o "acesso anterior") fica como está. */
export function effectiveModules(
  classIds: readonly string[],
  classes: readonly Pick<UserClass, 'id' | 'modules'>[],
  current: readonly string[],
): string[] {
  const ids = new Set(classIds);
  const own = classes.filter(c => ids.has(c.id));
  if (!own.length) return normalizeModules(current);
  return normalizeModules([...own.flatMap(c => normalizeClassModules(c.modules)), ...current.filter(isNoticeSection)]);
}

type Person = { id: string; role: string; modules?: readonly string[]; classIds?: readonly string[] };

/** Situação da pessoa na troca para as classes: com classe; com o "acesso anterior" (sem classe, mas com módulos da
 * lista de antes); ou sem classe e sem módulo nenhum (quem chegou pelo Portal). Admin vê tudo e não precisa de classe
 * (regra 7). */
export type ClassStatus = 'admin' | 'classes' | 'legacy' | 'none';
export function classStatus(user: Person): ClassStatus {
  if (user.role === 'admin') return 'admin';
  if (user.classIds?.length) return 'classes';
  return (user.modules ?? []).some(m => !isNoticeSection(m)) ? 'legacy' : 'none';
}

/** Os módulos de classe do "acesso anterior" (sem os avisos), para o rótulo "Acesso anterior · N módulos". */
export const legacyModules = (user: Person) => normalizeModules(user.modules ?? []).filter(m => !isNoticeSection(m));

/** De qual classe vem cada módulo da pessoa (visão "Acesso final", regra 13): nomes das classes por seção. Para
 * quem está com o acesso anterior, a seção aponta para `legacy`. */
export function moduleSources(
  user: Person,
  classes: readonly Pick<UserClass, 'id' | 'name' | 'modules'>[],
): Record<string, { classes: string[]; legacy: boolean }> {
  const out: Record<string, { classes: string[]; legacy: boolean }> = {};
  const status = classStatus(user);
  if (status === 'legacy') {
    for (const section of legacyModules(user)) out[section] = { classes: [], legacy: true };
    return out;
  }
  const ids = new Set(user.classIds ?? []);
  for (const c of classes) {
    if (!ids.has(c.id)) continue;
    for (const section of normalizeClassModules(c.modules)) (out[section] ??= { classes: [], legacy: false }).classes.push(c.name);
  }
  return out;
}

/** Retirar esta classe deixaria a pessoa sem nenhuma (regra 10)? Admin não precisa de classe. */
export function isLastClass(user: Person, classId: string): boolean {
  if (user.role === 'admin') return false;
  const ids = user.classIds ?? [];
  return ids.length === 1 && ids[0] === classId;
}

/** Classes em lote (regra 12): as classes da pessoa depois de dar ou retirar as mesmas classes de várias pessoas, ou
 * `null` quando nada muda. A retirada nunca deixa sem classe quem não é admin (regra 10 também no lote): essa pessoa
 * fica como está, e os botões contam só quem muda de fato. */
export function classBatchChange(
  user: Person,
  batch: { classIds: readonly string[]; enabled: boolean },
  order: readonly string[],
): string[] | null {
  const current = order.filter(id => (user.classIds ?? []).includes(id));
  const ids = [...new Set(batch.classIds)].filter(id => order.includes(id));
  if (!ids.length) return null;
  const next = order.filter(id => (batch.enabled ? current.includes(id) || ids.includes(id) : current.includes(id) && !ids.includes(id)));
  if (!batch.enabled && next.length === 0 && user.role !== 'admin') return null;
  return next.join() === current.join() ? null : next;
}

/** O que muda para os membros quando uma classe passa de `before` para `after` (barra "alteração não salva", regra
 * 8): por seção, quem ganha e quem perde, descontando quem continua com o módulo por outra classe. */
export function classEditImpact(
  classId: string,
  after: readonly string[],
  users: readonly Person[],
  classes: readonly Pick<UserClass, 'id' | 'modules'>[],
): { gains: Record<string, string[]>; losses: Record<string, string[]>; members: number } {
  const gains: Record<string, string[]> = {};
  const losses: Record<string, string[]> = {};
  const edited = classes.map(c => (c.id === classId ? { ...c, modules: [...after] } : c));
  let members = 0;
  for (const user of users) {
    if (user.role === 'admin' || !(user.classIds ?? []).includes(classId)) continue;
    members++;
    const was = new Set(effectiveModules(user.classIds ?? [], classes, user.modules ?? []));
    const will = new Set(effectiveModules(user.classIds ?? [], edited, user.modules ?? []));
    for (const s of will) if (!was.has(s)) (gains[s] ??= []).push(user.id);
    for (const s of was) if (!will.has(s)) (losses[s] ??= []).push(user.id);
  }
  return { gains, losses, members };
}

/** Sugestão de classe para quem está com o acesso anterior (regra 14): a classe, ou a classe somada a uma
 * complementar, que reproduz o acesso de hoje com o menor número de módulos perdidos e, empatando, de ganhos. Com
 * duas classes, só entra a segunda se ela é pequena (até 2 módulos), para a sugestão não virar uma colcha. */
export function suggestClasses(
  user: Person,
  classes: readonly Pick<UserClass, 'id' | 'modules'>[],
): { classIds: string[]; gains: string[]; losses: string[] } | null {
  const have = new Set(legacyModules(user));
  if (!have.size || !classes.length) return null;
  const candidates: string[][] = classes.map(c => [c.id]);
  for (const a of classes)
    for (const b of classes) if (a.id !== b.id && normalizeClassModules(b.modules).length <= 2) candidates.push([a.id, b.id]);
  let best: { classIds: string[]; gains: string[]; losses: string[]; score: number } | null = null;
  for (const ids of candidates) {
    const got = new Set(classes.filter(c => ids.includes(c.id)).flatMap(c => normalizeClassModules(c.modules)));
    const losses = [...have].filter(s => !got.has(s));
    const gains = [...got].filter(s => !have.has(s));
    const score = losses.length * 100 + gains.length * 2 + (ids.length - 1);
    if (!best || score < best.score) best = { classIds: ids, gains: normalizeModules(gains), losses: normalizeModules(losses), score };
  }
  if (!best) return null;
  const order = classes.map(c => c.id);
  return { classIds: order.filter(id => best!.classIds.includes(id)), gains: best.gains, losses: best.losses };
}

/** Id de classe novo a partir do nome ("Engenharia da obra" → "engenharia-da-obra"), com sufixo se já existir. */
export function classIdFromName(name: string, taken: readonly string[]): string {
  const base =
    textKey(name)
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'classe';
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}
