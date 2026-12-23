import type { User, Work } from '@/domain/entities';
import { classStatus } from '@/application/user-classes';

/** Lista da tela de usuários (Configurações): pesquisa, filtros e ordem, sem estado de tela. Com
 * dezenas de pessoas, a lista na ordem do banco obrigava a procurar cada nome rolando a página. */
export type UserSortKey = 'name' | 'role';
export type UserSort = { key: UserSortKey; dir: 'asc' | 'desc' };
export const DEFAULT_USER_SORT: UserSort = { key: 'name', dir: 'asc' };

/** Valor do filtro de obra para "quem não tem nenhuma obra liberada" (cadastro recém-aprovado). */
export const NO_WORK = 'sem-obra';
/** Valores do filtro de classe (20/12/2026, classes de usuário) que não são classe: "Sem classe" (nem classe nem
 * acesso anterior, como quem chega pelo Portal) e "Acesso anterior (a conferir)" (sem classe, com os módulos de antes
 * da troca). Levam ":", que um id de classe nunca tem (`classIdFromName`), para não colidir com uma classe chamada
 * "Sem classe". */
export const NO_CLASS = ':sem-classe';
export const LEGACY_ACCESS = ':acesso-anterior';
export interface UserFilter {
  query: string;
  /** Tipo de usuário (papel ou "tst"); vazio = todos. */
  role: UserType | '';
  /** Id da obra, `NO_WORK` ou vazio (todas). */
  workId: string;
  /** Id da classe, `NO_CLASS`, `LEGACY_ACCESS` ou vazio (todas). Ausente = todas. */
  classId?: string;
}
export const EMPTY_USER_FILTER: UserFilter = { query: '', role: '', workId: '', classId: '' };

/** Do menor ao maior poder, a ordem do seletor de papel. */
export const ROLE_ORDER: readonly User['role'][] = ['viewer', 'planner', 'manager', 'admin'];

/** Tipo de usuário mostrado no seletor "Papel" (05/11/2026): os quatro papéis e o TST, técnico de segurança
 * do trabalho. No banco, o TST é o papel consulta com a marca `profiles.tst`: ele lança e finaliza na aba 6
 * (Segurança do trabalho) e, no resto do sistema, consulta. Guardar assim evita um quinto papel que
 * passaria pelos testes de "não é consulta" das outras telas e ganharia escrita no planejamento. */
export type UserType = User['role'] | 'tst';
export const USER_TYPE_ORDER: readonly UserType[] = ['viewer', 'tst', 'planner', 'manager', 'admin'];
export const USER_TYPE_LABELS: Record<UserType, string> = {
  viewer: 'Consulta',
  tst: 'TST',
  planner: 'Planejador',
  manager: 'Gestor',
  admin: 'Admin',
};
export const userType = (user: Pick<User, 'role' | 'tst'>): UserType => (user.role === 'viewer' && user.tst ? 'tst' : user.role);
/** O que gravar para dar à pessoa um tipo: o papel e a marca de TST. */
export const typeToProfile = (type: UserType): { role: User['role']; tst: boolean } =>
  type === 'tst' ? { role: 'viewer', tst: true } : { role: type, tst: false };

const textKey = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ').trim();
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base', numeric: true });

/** Cada palavra pesquisada precisa aparecer no nome ou no e-mail, sem diferença de acento ou caixa. */
export function matchesUser(user: User, email: string | undefined, query: string) {
  const haystack = textKey(`${user.name} ${email ?? ''}`);
  return textKey(query)
    .split(' ')
    .filter(Boolean)
    .every(term => haystack.includes(term));
}

/** Filtro de classe: quem tem a classe, quem está sem classe ou quem está com o acesso anterior (`classStatus`).
 * Admin não tem classe nem acesso anterior: só aparece em "Com a classe" se a tiver gravada. */
export function matchesClassFilter(user: Pick<User, 'role' | 'modules' | 'classIds'> & { id: string }, classId: string): boolean {
  if (!classId) return true;
  if (classId === NO_CLASS) return classStatus(user) === 'none';
  if (classId === LEGACY_ACCESS) return classStatus(user) === 'legacy';
  return (user.classIds ?? []).includes(classId);
}

export function listUsers(users: readonly User[], emails: Record<string, string>, filter: UserFilter, sort: UserSort): User[] {
  const sign = sort.dir === 'asc' ? 1 : -1;
  return users
    .filter(user => {
      if (filter.role && userType(user) !== filter.role) return false;
      if (filter.workId === NO_WORK ? user.workIds.length > 0 : filter.workId && !user.workIds.includes(filter.workId)) return false;
      if (filter.classId && !matchesClassFilter(user, filter.classId)) return false;
      return matchesUser(user, emails[user.id], filter.query);
    })
    .sort((a, b) =>
      sort.key === 'role'
        ? sign * (USER_TYPE_ORDER.indexOf(userType(a)) - USER_TYPE_ORDER.indexOf(userType(b))) || byName(a, b)
        : sign * byName(a, b) || a.id.localeCompare(b.id),
    );
}

/** Clicar na coluna já ordenada inverte o sentido; outra coluna começa crescente. */
export const nextUserSort = (current: UserSort, key: UserSortKey): UserSort =>
  current.key === key ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' };

export const isFiltered = (filter: UserFilter) => !!(filter.query.trim() || filter.role || filter.workId || filter.classId);

/** Colunas de obra em ordem alfabética, como a lista de obras. */
export const worksByName = (works: readonly Work[]) => [...works].sort(byName);

/** "A", "A e B", "A, B e C". */
const joinPt = (items: readonly string[]) =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`;
type TargetGroup = { names: readonly string[]; one: string; many: string };
/** Até três itens, por extenso; de quatro em diante, só a contagem por campo. */
function targetsLabel(groups: readonly TargetGroup[]): string {
  const names = groups.flatMap(g => g.names);
  if (names.length <= 3) return joinPt(names);
  return joinPt(groups.filter(g => g.names.length).map(g => (g.names.length === 1 ? `1 ${g.one}` : `${g.names.length} ${g.many}`)));
}

/** O que o lote de acessos leva, por extenso (12/11/2026): "Mozine", "Mozine e Curto prazo", "Atmos, Mozine e
 * Curto prazo"; de quatro itens em diante, só a contagem por campo ("5 obras e 2 módulos"). */
export function bulkTargetsLabel(workNames: readonly string[], moduleNames: readonly string[]): string {
  return targetsLabel([
    { names: workNames, one: 'obra', many: 'obras' },
    { names: moduleNames, one: 'módulo', many: 'módulos' },
  ]);
}

/** O mesmo rótulo para o lote desde as classes de usuário (20/12/2026, regra 12): obras, classes e avisos por e-mail
 * ("Atmos, Engenharia da obra e Aviso de embargo"; de quatro em diante, "2 obras, 1 classe e 2 avisos"). */
export function bulkAccessLabel(targets: { works: readonly string[]; classes: readonly string[]; notices: readonly string[] }): string {
  return targetsLabel([
    { names: targets.works, one: 'obra', many: 'obras' },
    { names: targets.classes, one: 'classe', many: 'classes' },
    { names: targets.notices, one: 'aviso', many: 'avisos' },
  ]);
}

/** Revogar estas classes deixaria a pessoa sem nenhuma (regra 10 no lote)? Ela fica como está; a barra avisa quantas
 * são. Só conta quem tem ao menos uma das classes escolhidas; admin não precisa de classe. */
export function losesLastClass(user: Pick<User, 'role' | 'classIds'>, classIds: readonly string[], order: readonly string[]): boolean {
  if (user.role === 'admin' || !classIds.length) return false;
  const own = order.filter(id => (user.classIds ?? []).includes(id));
  return own.some(id => classIds.includes(id)) && own.every(id => classIds.includes(id));
}

/** Texto da sugestão para quem está com o acesso anterior (regra 14): "Engenharia da obra + Concluir apontamentos,
 * ganha 4 módulos, perde 1". */
export function suggestionLabel(
  suggestion: { classIds: readonly string[]; gains: readonly string[]; losses: readonly string[] },
  classes: readonly { id: string; name: string }[],
): string {
  const names = suggestion.classIds.map(id => classes.find(c => c.id === id)?.name ?? id).join(' + ');
  const gains = suggestion.gains.length;
  return [
    names,
    gains ? `ganha ${gains === 1 ? '1 módulo' : `${gains} módulos`}` : '',
    suggestion.losses.length ? `perde ${suggestion.losses.length}` : '',
  ]
    .filter(Boolean)
    .join(', ');
}
