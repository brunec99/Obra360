import { createHmac, timingSafeEqual } from 'node:crypto';
import type { User } from '../../domain/entities';

/** Identidade que o proxy repassa às rotas depois de validar a sessão, para cada requisição ir ao
 * Supabase Auth uma vez só (a segunda ida era boa parte dos segundos de cada gravação do curto prazo).
 *
 * Por que assinar, e não só apagar o que vem do navegador: o `matcher` do proxy deixa endereços de fora
 * (`/login`, `/campo/…`, e toda página com sufixo de imagem: `/obras/x.png` cai na tela `[obraId]` sem
 * proxy; em `api/` o sufixo deixou de valer em 01/12/2026), e nesses a rota receberia um cabeçalho forjado
 * intacto. A assinatura HMAC com um segredo que só o servidor tem fecha isso: sem ela, ou com ela errada,
 * a rota ignora os cabeçalhos e lê a sessão dos cookies como antes.
 *
 * Desde 23/12/2026 o perfil também segue por aqui, nos endereços em que o proxy já o lê para decidir o módulo
 * (`trustedProfileHeaders` / `trustedProfileFrom`, mais abaixo): a rota usa a mesma linha de `profiles` que o
 * proxy leu naquela requisição e não vai ao banco de novo.
 *
 * Funções puras (sem rede nem estado): quem chama passa o segredo (e, no perfil, a hora). */

export const TRUSTED_HEADER_PREFIX = 'x-obra360-';
export const TRUSTED_USER_ID_HEADER = 'x-obra360-user-id';
export const TRUSTED_USER_EMAIL_HEADER = 'x-obra360-user-email';
export const TRUSTED_USER_SIGNATURE_HEADER = 'x-obra360-user-sig';
/** Perfil lido pelo proxy: JSON em base64url, a hora da leitura (ms) e a assinatura dos dois com o id. */
export const TRUSTED_PROFILE_HEADER = 'x-obra360-profile';
export const TRUSTED_PROFILE_AT_HEADER = 'x-obra360-profile-at';
export const TRUSTED_PROFILE_SIGNATURE_HEADER = 'x-obra360-profile-sig';
/** Validade do perfil repassado. Proxy e rota rodam no mesmo processo, um logo depois do outro: 30 s sobram
 * para o caminho normal e limitam o que valeria um cabeçalho copiado de dentro do servidor (ver
 * `trustedProfileFrom`). Rota que só pede o perfil depois disso (envio demorado) lê o banco, como antes. */
export const TRUSTED_PROFILE_MAX_AGE_MS = 30_000;
/** Teto do perfil em base64url. Um perfil com 60 obras e todos os módulos fica perto de 4 mil caracteres; acima
 * do teto o proxy não repassa e a rota lê o banco, para o cabeçalho nunca chegar perto dos limites usuais (8 KB
 * por cabeçalho, 16 KB no total do Node) somado aos cookies de sessão. */
export const TRUSTED_PROFILE_MAX_LENGTH = 4096;

export type TrustedUser = { id: string; email: string | undefined };
export type HeaderReader = { get(name: string): string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Valor de cabeçalho HTTP sem risco: só ASCII imprimível, sem espaço nem quebra de linha (que `Headers.set` rejeita).
const HEADER_SAFE = /^[\x21-\x7e]+$/;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
// Hora em milissegundos, só dígitos (sem sinal, espaço nem notação que `Number()` aceitaria).
const TIMESTAMP = /^[1-9][0-9]{0,15}$/;
const PROFILE_ROLES: ReadonlySet<string> = new Set(['viewer', 'planner', 'manager', 'admin']);
const PROFILE_KEYS: ReadonlySet<string> = new Set(['id', 'createdAt', 'updatedAt', 'name', 'role', 'workIds', 'modules', 'tst']);

/** Tamanho mínimo do segredo dedicado. Um valor curto deixaria calcular a assinatura de outra pessoa por
 * tentativa (id e e-mail são conhecidos de quem está logado); abaixo disso ele é ignorado. */
export const TRUSTED_HEADER_SECRET_MIN_LENGTH = 32;

/** Segredo da assinatura: um dedicado, se existir e tiver ao menos 32 caracteres, senão a chave de serviço
 * do Supabase, que já é exclusiva do servidor e longa. Sem nenhum dos dois o proxy não repassa identidade e
 * as rotas seguem lendo a sessão (mais lento, igualmente seguro). */
export function trustedHeaderSecret(env: Record<string, string | undefined> = process.env): string | undefined {
  const dedicated = env.OBRA360_TRUSTED_HEADER_SECRET;
  if (dedicated && dedicated.length >= TRUSTED_HEADER_SECRET_MIN_LENGTH) return dedicated;
  return env.SUPABASE_SERVICE_ROLE_KEY || undefined;
}

function signature(id: string, email: string, secret: string): string {
  // Separador que nunca aparece num valor de cabeçalho, para `a` + `bc` não assinar igual a `ab` + `c`.
  return createHmac('sha256', secret).update(`${id}\n${email}`).digest('hex');
}

/** Cabeçalhos a escrever na requisição encaminhada, ou `null` quando não há como assiná-la (sem segredo,
 * id fora do formato, e-mail que não cabe num cabeçalho): nesse caso a rota lê a sessão por conta própria. */
export function trustedUserHeaders(user: { id: string; email?: string | null }, secret: string | undefined): Record<string, string> | null {
  if (!secret || !UUID.test(user.id)) return null;
  const email = user.email ?? '';
  if (email && !HEADER_SAFE.test(email)) return null;
  const headers: Record<string, string> = {
    [TRUSTED_USER_ID_HEADER]: user.id,
    [TRUSTED_USER_SIGNATURE_HEADER]: signature(user.id, email, secret),
  };
  if (email) headers[TRUSTED_USER_EMAIL_HEADER] = email;
  return headers;
}

/** Lê a identidade repassada pelo proxy. Devolve `null` se faltar id, se ele não for UUID, se não houver
 * segredo ou se a assinatura não bater com id + e-mail: aí a rota volta ao Supabase Auth. */
export function trustedUserFrom(headers: HeaderReader, secret: string | undefined): TrustedUser | null {
  if (!secret) return null;
  const id = headers.get(TRUSTED_USER_ID_HEADER);
  const signed = headers.get(TRUSTED_USER_SIGNATURE_HEADER);
  if (!id || !signed || !UUID.test(id)) return null;
  const email = headers.get(TRUSTED_USER_EMAIL_HEADER) ?? '';
  const expected = Buffer.from(signature(id, email, secret), 'utf8');
  const received = Buffer.from(signed, 'utf8');
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;
  return { id, email: email || undefined };
}

/** Linha de `profiles` no formato que as rotas usam. É a conversão que `loadProfile` (`supabase-server.ts`)
 * sempre fez; mora aqui para o proxy e a rota converterem a linha do mesmo jeito, e o perfil repassado ser
 * igual ao que a rota leria. Sem linha, `null`. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a linha vem de `select('*')`, sem tipo gerado.
export function profileFromRow(data: any): User | null {
  if (!data) return null;
  return {
    id: data.id,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
    name: data.name,
    role: data.role,
    workIds: data.work_ids,
    modules: Array.isArray(data.module_access) ? data.module_access : [],
    ...(data.tst === true ? { tst: true } : {}),
  };
}

const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string');

/** Perfil no formato exato que cabe repassar, ou `null`. Vale nos dois lados: o proxy só repassa o que passa
 * aqui, e a rota só aceita o que passa aqui. Tudo o que o JSON não devolveria idêntico (campo fora do
 * esperado, tipo diferente do que o banco garante, papel desconhecido, campo a mais) faz desistir do
 * repasse, e a rota lê o banco como sempre leu. Campo novo em `profileFromRow` precisa entrar aqui também:
 * o teste de ida e volta acusa quando falta. */
function forwardableProfile(value: unknown): User | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const profile = value as Record<string, unknown>;
  if (Object.keys(profile).some(key => !PROFILE_KEYS.has(key))) return null;
  const { id, createdAt, updatedAt, name, role, workIds, modules, tst } = profile;
  if (typeof id !== 'string' || !UUID.test(id)) return null;
  if (typeof createdAt !== 'string' || typeof updatedAt !== 'string' || typeof name !== 'string') return null;
  if (typeof role !== 'string' || !PROFILE_ROLES.has(role)) return null;
  if (!isStringList(workIds) || !isStringList(modules)) return null;
  if (tst !== undefined && tst !== true) return null;
  return { id, createdAt, updatedAt, name, role: role as User['role'], workIds, modules, ...(tst === true ? { tst: true } : {}) };
}

function profileSignature(id: string, issuedAt: string, payload: string, secret: string): string {
  // O prefixo separa esta assinatura da de identidade (que começa pelo id, um UUID): uma nunca vale pela
  // outra. Id, hora e base64url não têm quebra de linha, então os campos não se misturam.
  return createHmac('sha256', secret).update(`obra360-profile-v1\n${id}\n${issuedAt}\n${payload}`).digest('hex');
}

/** Cabeçalhos do perfil que o proxy acabou de ler para `userId`, ou `null` quando não dá para repassar (sem
 * segredo, perfil de outra pessoa ou fora do formato, grande demais): aí a rota lê `profiles` por conta
 * própria. `now` é a hora da leitura, em ms; entra na assinatura e dá a validade. */
export function trustedProfileHeaders(
  profile: User | null | undefined,
  userId: string,
  secret: string | undefined,
  now: number,
): Record<string, string> | null {
  if (!secret || !UUID.test(userId) || !Number.isSafeInteger(now) || now <= 0) return null;
  const exact = forwardableProfile(profile);
  if (!exact || exact.id !== userId) return null;
  const payload = Buffer.from(JSON.stringify(exact), 'utf8').toString('base64url');
  if (payload.length > TRUSTED_PROFILE_MAX_LENGTH) return null;
  const issuedAt = String(now);
  return {
    [TRUSTED_PROFILE_HEADER]: payload,
    [TRUSTED_PROFILE_AT_HEADER]: issuedAt,
    [TRUSTED_PROFILE_SIGNATURE_HEADER]: profileSignature(userId, issuedAt, payload, secret),
  };
}

/** Lê o perfil repassado pelo proxy para `userId` (o id de quem a rota acabou de identificar). Devolve `null`,
 * e a rota lê `profiles` no banco, se:
 * - a identidade desta requisição não veio do proxy ou é de outra pessoa (o perfil só vale junto com a
 *   identidade assinada, nunca com a sessão lida dos cookies);
 * - faltar cabeçalho, ou a assinatura não bater com id + hora + conteúdo (adulterado, de outro usuário,
 *   forjado sem o segredo);
 * - a hora estiver no futuro ou passar de `TRUSTED_PROFILE_MAX_AGE_MS`;
 * - o conteúdo não for um perfil no formato exato, ou for de outro id.
 *
 * Por que a validade: nos endereços que passam pelo proxy, ele apaga todo `x-obra360-*` que chega e escreve
 * os seus, então repetir um cabeçalho antigo não adianta. Nos que não passam (ver o `matcher`), um
 * cabeçalho assinado copiado de dentro do servidor seria aceito; ele nunca sai para o navegador, mas a
 * validade garante que, mesmo assim, um perfil antigo (um papel de admin já retirado) não volte a valer. */
export function trustedProfileFrom(
  headers: HeaderReader,
  userId: string,
  secret: string | undefined,
  now: number = Date.now(),
): User | null {
  if (!secret || trustedUserFrom(headers, secret)?.id !== userId) return null;
  const payload = headers.get(TRUSTED_PROFILE_HEADER);
  const issuedAt = headers.get(TRUSTED_PROFILE_AT_HEADER);
  const signed = headers.get(TRUSTED_PROFILE_SIGNATURE_HEADER);
  if (!payload || !issuedAt || !signed) return null;
  if (payload.length > TRUSTED_PROFILE_MAX_LENGTH || !BASE64URL.test(payload) || !TIMESTAMP.test(issuedAt)) return null;
  // A assinatura é conferida antes de abrir o conteúdo: nada que não veio do proxy chega ao `JSON.parse`.
  const expected = Buffer.from(profileSignature(userId, issuedAt, payload, secret), 'utf8');
  const received = Buffer.from(signed, 'utf8');
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;
  const age = now - Number(issuedAt);
  if (!(age >= 0 && age <= TRUSTED_PROFILE_MAX_AGE_MS)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  const profile = forwardableProfile(parsed);
  return profile && profile.id === userId ? profile : null;
}

/** Apaga todo `x-obra360-*` dos cabeçalhos (os que o navegador tenha mandado), para só o proxy escrevê-los.
 * Altera e devolve o mesmo objeto. */
export function stripTrustedHeaders(headers: Headers): Headers {
  for (const name of [...headers.keys()]) if (name.toLowerCase().startsWith(TRUSTED_HEADER_PREFIX)) headers.delete(name);
  return headers;
}
