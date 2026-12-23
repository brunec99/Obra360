import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { devBypassProfileId } from '@/infrastructure/auth/dev-bypass';
import { redirectToPortal } from '@/infrastructure/auth/portal-entry';
import {
  profileFromRow,
  stripTrustedHeaders,
  trustedHeaderSecret,
  trustedProfileHeaders,
  trustedUserHeaders,
} from '@/infrastructure/auth/trusted-user';
import {
  hasApiAccess,
  hasDeveloperAccess,
  hasSectionAccess,
  isDeveloperEmail,
  isRestrictedApi,
  restrictedPageRedirect,
  restrictedSectionOf,
  RESTRICTED_MODULE_MESSAGE,
} from '@/application/module-access';
import { getServiceClient } from '@/infrastructure/repositories/supabase/client';
import type { User } from '@/domain/entities';

/** Papel e permissão de teste do perfil, lidos pelo servidor (a chave anônima não lê `profiles`).
 * Falha conta como "sem papel": na dúvida, o endereço restrito continua fechado. O proxy roda em
 * Node.js no Next 16. `profile` é a mesma linha, no formato das rotas, para seguir adiante assinada
 * (`forwardedHeaders`); `null` sem linha ou com falha, e aí a rota lê o banco por conta própria. */
async function profileAccessOf(userId: string): Promise<{ role: string | null; modules: string[]; profile: User | null }> {
  try {
    // `*` e não as colunas pelo nome: antes da migração 0031 a coluna `module_access` não existe, e pedi-la
    // derrubaria a consulta inteira (e com ela o papel de admin).
    const { data, error } = await getServiceClient().from('profiles').select('*').eq('id', userId).maybeSingle();
    return {
      role: (data?.role as string | undefined) ?? null,
      modules: Array.isArray(data?.module_access) ? data.module_access : [],
      profile: error ? null : profileFromRow(data),
    };
  } catch {
    return { role: null, modules: [], profile: null };
  }
}

/** Cabeçalhos da requisição que seguem para a rota. Todo `x-obra360-*` que o navegador tenha mandado cai
 * aqui, em qualquer caminho que encaminhe a requisição (sem usuário, acesso local sem login, sessão
 * válida): só o proxy escreve esses cabeçalhos, e só depois de `getUser()` confirmar a sessão — é o que
 * permite à rota reaproveitar a identidade sem ir ao Supabase Auth de novo. Os cabeçalhos vão assinados
 * (`trustedUserHeaders`) porque alguns endereços não passam por aqui (ver o `matcher`). Clona
 * `request.headers` na hora, para levar o cookie de sessão renovado quando `setAll` o reescreve.
 *
 * `profile` (23/12/2026) é o perfil que o proxy acabou de ler para decidir o módulo: segue assinado junto
 * com a identidade, com a hora da leitura, e `loadProfile` o usa no lugar de ler `profiles` de novo. Só
 * segue se a identidade também seguiu; fora disso (sem segredo, perfil grande demais ou fora do formato) a
 * rota lê o banco, como antes. */
function forwardedHeaders(request: NextRequest, user?: { id: string; email?: string }, profile?: User | null): Headers {
  const headers = stripTrustedHeaders(new Headers(request.headers));
  const secret = trustedHeaderSecret();
  const trusted = user && trustedUserHeaders(user, secret);
  if (!trusted) return headers;
  for (const [name, value] of Object.entries(trusted)) headers.set(name, value);
  const trustedProfile = profile && trustedProfileHeaders(profile, user.id, secret, Date.now());
  if (trustedProfile) for (const [name, value] of Object.entries(trustedProfile)) headers.set(name, value);
  return headers;
}

/** Só a navegação de página guarda o caminho de volta: pré-carregamento e busca interna do Next (RSC) não
 * podem trocar o destino que a pessoa abriu. */
function isPageNavigation(request: NextRequest): boolean {
  return request.method === 'GET' && !request.headers.has('rsc') && !request.headers.has('next-router-prefetch');
}

export async function proxy(request: NextRequest) {
  // 01/12/2026: o login com Google saiu (entrada só pelo Portal). O desvio do `?code=` do Supabase para o
  // `/auth/callback` saiu junto: não há mais volta de OAuth para tratar aqui.
  // O acesso local sem login não repassa identidade: a rota resolve pelo mesmo `devBypassProfileId`.
  if (devBypassProfileId()) return NextResponse.next({ request: { headers: forwardedHeaders(request) } });
  let response = NextResponse.next({ request: { headers: forwardedHeaders(request) } });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: cookiesToSet => {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        // Recria a resposta para a rota receber o cookie renovado; a limpeza dos `x-obra360-*` vem junto.
        response = NextResponse.next({ request: { headers: forwardedHeaders(request) } });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    if (request.nextUrl.pathname.startsWith('/api/'))
      return NextResponse.json({ error: 'Sessão expirada. Entre de novo pelo Portal Inteligência.' }, { status: 401 });
    // Sem sessão, a entrada é pelo Portal (padrão de login único da ATR, 01/12/2026). A página pedida fica
    // guardada para `/portal-login` levar a pessoa de volta a ela.
    const back = isPageNavigation(request) ? request.nextUrl.pathname + request.nextUrl.search : null;
    return redirectToPortal(request, back);
  }
  // Sessão confirmada: a identidade segue à rota nos cabeçalhos assinados, e `getAuthUser` dispensa a
  // segunda ida ao Supabase Auth. Os cookies renovados em `setAll` passam para a resposta nova.
  const forward = (profile?: User | null) => {
    const forwarded = NextResponse.next({ request: { headers: forwardedHeaders(request, user, profile) } });
    response.cookies.getAll().forEach(cookie => forwarded.cookies.set(cookie));
    response = forwarded;
  };
  forward();
  // 12/11/2026: o Kanban saiu de `vagoes?visao=pendencias` para `/restricoes` (aba 1.4, módulo próprio). O
  // endereço antigo, que está nos e-mails já enviados, é desviado aqui, antes da conferência do módulo
  // `vagoes`: quem tem só o quadro não pode cair no dashboard por causa do endereço velho.
  const oldBoard = request.nextUrl.pathname.match(/^\/obras\/([^/]+)\/vagoes\/?$/);
  if (oldBoard && request.nextUrl.searchParams.get('visao') === 'pendencias') {
    const url = request.nextUrl.clone();
    url.pathname = `/obras/${oldBoard[1]}/restricoes`;
    url.searchParams.delete('visao');
    const moved = NextResponse.redirect(url);
    response.cookies.getAll().forEach(cookie => moved.cookies.set(cookie));
    return moved;
  }
  // Módulos liberados por pessoa (desde 08/11/2026 também o curto prazo e a terminalidade): ficam com quem
  // desenvolve (DEVELOPER_EMAILS), com os admins e com quem tem o módulo liberado pelo admin; quem não tem
  // cai no dashboard da obra. O acesso local sem login já saiu acima e conta como desenvolvedor. As rotas
  // repetem a conferência. O perfil só é lido do banco quando o e-mail não basta e o endereço é restrito,
  // para as demais requisições não pagarem uma consulta a mais.
  const { pathname } = request.nextUrl;
  const restrictedApi = isRestrictedApi(pathname);
  const target = restrictedPageRedirect(pathname);
  // `profile` é o perfil lido aqui, quando foi preciso ler (quem desenvolve passa pelo e-mail, sem leitura).
  const allowed = async (): Promise<{ ok: boolean; profile: User | null }> => {
    if (isDeveloperEmail(user.email, process.env.DEVELOPER_EMAILS)) return { ok: true, profile: null };
    const { role, modules, profile } = await profileAccessOf(user.id);
    const access = { developer: hasDeveloperAccess({ email: user.email, role }, process.env.DEVELOPER_EMAILS), modules };
    if (access.developer) return { ok: true, profile };
    const ok = restrictedApi ? hasApiAccess(pathname, access) : hasSectionAccess(restrictedSectionOf(pathname) ?? '', access);
    return { ok, profile };
  };
  if (restrictedApi || target) {
    const { ok, profile } = await allowed();
    if (!ok) {
      if (restrictedApi) return NextResponse.json({ error: RESTRICTED_MODULE_MESSAGE }, { status: 403 });
      if (target) {
        const url = request.nextUrl.clone();
        url.pathname = target;
        url.search = '';
        const redirect = NextResponse.redirect(url);
        // A sessão renovada nesta requisição segue junto com o desvio.
        response.cookies.getAll().forEach(cookie => redirect.cookies.set(cookie));
        return redirect;
      }
    } else if (profile) {
      // 23/12/2026: o perfil que liberou o endereço segue à rota, assinado, e ela não lê `profiles` de novo
      // (era a segunda leitura da mesma linha em quase toda requisição de módulo). É o perfil desta
      // requisição, lido agora: nada fica guardado de uma requisição para outra.
      forward(profile);
    }
  }
  return response;
}

// As telas de `/campo/` (terminalidade no celular, sem sinal) ficam fora: são cascas estáticas, sem
// dado nenhum, que o service worker guarda para abrir sem sinal; um desvio para o login viraria a
// casca guardada. Os dados vêm das APIs, que continuam passando por aqui. `campo-sw.js` também.
// `manifest.webmanifest` e `apple-icon` ficam fora porque o navegador os busca sem cookie de sessão;
// sem isso o atalho na tela inicial recebia a página de login no lugar do manifest.
// O `wasm` na lista é o binário do web-ifc: sem ele aqui, a sessão expirada devolveria
// a página de login no lugar do módulo, e o visualizador falharia sem dizer por quê.
// `/checklist/<token>` e `/api/publico/` (12/11/2026) são o checklist de equipamentos pelo QR: o operador não
// tem conta, e quem autoriza é o segredo do link, conferido pela própria rota. Nada mais mora em `api/publico/`.
// `/portal-login` é a entrada pelo Portal Inteligência: chega sem sessão e quem autoriza é o token do Portal.
// `/login` (01/12/2026) não é mais tela: só leva ao Portal guardando o caminho de volta, e confere a sessão
// sozinho. Fica para os links antigos (e-mails, telas de campo) continuarem funcionando.
// O filtro por extensão (imagens e `wasm`) vale só fora de `api/` (revisão do Thiago, 01/12/2026): antes, um
// `/api/...png` também pulava o proxy. As rotas se protegem sozinhas, então nada vazava; agora toda API passa aqui.
export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon\\.ico|icon\\.svg|apple-icon|manifest\\.webmanifest|login|portal-login|privacidade|campo/|checklist/|api/publico/|campo-sw\\.js|(?!api/).*\\.(?:png|jpg|jpeg|svg|webp|gif|ico|wasm)$).*)',
  ],
};
