/** Entrada só pelo Portal Inteligência (01/12/2026, padrão de login único dos sistemas da ATR).
 *
 * O Obra 360 não tem mais tela de login: quem chega sem sessão vai para o Portal, que decide quem entra
 * (conta, senha ou Google, segundo fator, pedido de acesso) e abre o Obra 360 por `/portal-login`. Dentro do
 * sistema, papel, obras e módulos continuam sendo do admin do Obra 360.
 *
 * Para a pessoa voltar à página em que estava (link de e-mail, telas de campo com a sessão vencida), o
 * caminho fica num cookie curto, lido só por `/portal-login` depois da troca do token. O Portal não leva
 * parâmetro nenhum de volta, então o cookie é o único jeito; o valor é sempre um caminho interno conferido
 * por `safeReturnPath`, nunca um endereço de outro site. */
import { NextResponse } from 'next/server';

/** Endereço do Portal. Constante e não variável de ambiente: é o mesmo em toda instalação, e variável nova
 * trava a publicação (PUBLICAR.md, item 3). */
export const PORTAL_URL = 'https://inteligencia.atrincorporadora.com.br';

/** Cookie com o caminho para onde voltar depois da entrada pelo Portal. */
export const RETURN_COOKIE = 'obra360_destino';
const RETURN_MAX_AGE_S = 15 * 60;
const RETURN_PATH = '/portal-login';

/** Destino padrão depois da entrada. */
export const DEFAULT_DESTINATION = '/obras';

// Endereços de entrada e saída: voltar para eles daria volta em círculo.
const LOOP = /^\/(?:login|portal-login|auth)(?:[/?#]|$)/;

/** Caminho interno seguro (`/obras/abc?x=1`), ou `null`. Recusa `//outro-site`, barra invertida, caractere
 * de controle e endereço absoluto; tira o `_rsc` (parâmetro interno do Next).
 *
 * A conferência do `//` vale também DEPOIS de normalizar (revisão do Thiago, 01/12/2026): `/a/..//site.com`,
 * `/.//site.com` e `/%2e//site.com` passam no texto de entrada, mas a normalização do `URL` os transforma em
 * `//site.com`, que o navegador lê como outro site. */
export function safeReturnPath(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const path = value.trim();
  if (!path.startsWith('/') || path.startsWith('//') || path.length > 2048) return null;
  if (/[\\\u0000-\u001f\u007f]/.test(path)) return null;
  const base = 'https://obra360.invalid';
  let url: URL;
  try {
    url = new URL(path, base);
  } catch {
    return null;
  }
  if (url.origin !== base) return null;
  url.searchParams.delete('_rsc');
  const result = url.pathname + url.search;
  if (!result.startsWith('/') || result.startsWith('//')) return null;
  return LOOP.test(result) ? null : result;
}

/** Endereço final do redirecionamento depois da entrada: o caminho pedido, só se ele continuar no mesmo
 * site; senão, a página inicial. Segunda trava, além de `safeReturnPath`, nos dois lugares que redirecionam
 * para um caminho vindo de fora (`/login?redirect=` e o cookie lido por `/portal-login`). */
export function internalRedirectUrl(path: string | null | undefined, origin: string): URL {
  const home = new URL(DEFAULT_DESTINATION, origin);
  if (!path) return home;
  try {
    const url = new URL(path, origin);
    return url.origin === home.origin ? url : home;
  } catch {
    return home;
  }
}

type RequestLike = { nextUrl: URL; headers: { get(name: string): string | null } };

/** Cookie `Secure` quando o navegador chegou por https. Atrás do proxy do servidor o Next vê http; o
 * protocolo real vem no `x-forwarded-proto`. */
function secureRequest(request: RequestLike): boolean {
  return request.nextUrl.protocol === 'https:' || request.headers.get('x-forwarded-proto')?.split(',')[0].trim() === 'https';
}

const cookieOptions = (request: RequestLike, maxAge: number) =>
  ({ httpOnly: true, secure: secureRequest(request), sameSite: 'lax', path: RETURN_PATH, maxAge }) as const;

/** Redireciona ao Portal (303: o navegador sempre segue com GET) e, se houver, guarda o caminho de volta. */
export function redirectToPortal(request: RequestLike, returnPath: string | null): NextResponse {
  const response = NextResponse.redirect(PORTAL_URL, { status: 303, headers: { 'Cache-Control': 'no-store' } });
  const back = safeReturnPath(returnPath);
  if (back && back !== DEFAULT_DESTINATION) response.cookies.set(RETURN_COOKIE, back, cookieOptions(request, RETURN_MAX_AGE_S));
  return response;
}

/** Apaga o cookie de volta (depois de usado). */
export function clearReturnCookie(request: RequestLike, response: NextResponse): NextResponse {
  response.cookies.set(RETURN_COOKIE, '', cookieOptions(request, 0));
  return response;
}
