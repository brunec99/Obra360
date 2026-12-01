import { NextResponse, type NextRequest } from 'next/server';
import { createServerSupabase } from '@/infrastructure/auth/supabase-server';
import { MENSAGENS_PORTAL, trocarTokenDoPortal } from '@/infrastructure/auth/portal-login';
import { DEFAULT_DESTINATION, PORTAL_URL, RETURN_COOKIE, clearReturnCookie, safeReturnPath } from '@/infrastructure/auth/portal-entry';
import { publicOrigin } from '@/infrastructure/public-origin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Entrada pelo Portal Inteligência: `/portal-login?token=...` (ver `infrastructure/auth/portal-login.ts`).
 * Desde 01/12/2026 é a única entrada do Obra 360 (não há mais tela de login própria).
 *
 * Em duas etapas, de propósito:
 * - GET devolve uma página mínima que tira o token da barra de endereço e o reenvia por POST. Um GET que
 *   queimasse o token seria disparado por qualquer pré-carregamento ou leitor de link e a pessoa cairia
 *   em "link já usado"; e o token sairia no histórico e no `Referer`.
 * - POST troca o token por sessão no servidor e leva para a página guardada antes de a pessoa ir ao Portal
 *   (cookie de `portal-entry.ts`) ou, sem ela, para `/obras`.
 *
 * Fica fora do proxy (`src/proxy.ts`): quem chega aqui ainda não tem sessão. */

// Nunca dentro de moldura de outro site: a página se envia sozinha, e um site alheio a esconderia num iframe.
const SEM_CACHE = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "frame-ancestors 'none'",
};

/** Política da página que se reenvia por POST. NÃO pode ser `no-referrer`: com ela o navegador manda
 * `Origin: null` no POST do formulário (especificação Fetch, "append a request Origin header") e a
 * conferência de origem do POST recusava toda entrada real pelo Portal (achado na 1ª entrada em produção,
 * 21/11/2026; o teste com curl passava porque mandava o Origin na mão). `same-origin` mantém o Origin no
 * POST para o próprio site e não manda nada para fora; o token já saiu da barra (replaceState) antes do envio. */
const REFERRER_DA_PAGINA = { 'Referrer-Policy': 'same-origin' };

function origemPublica(request: NextRequest) {
  return publicOrigin(request.headers, request.nextUrl.origin, process.env.PUBLIC_SITE_URL);
}

const escaparHtml = (texto: string) =>
  texto.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Falha na entrada: sem tela de login para onde voltar, a mensagem aparece aqui mesmo, com o caminho de
 * volta ao Portal. Texto fixo (`MENSAGENS_PORTAL`), nunca o detalhe do erro. */
function paginaDeErro(mensagem: string, status: number) {
  const html = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Obra 360 · entrada pelo Portal</title>
<style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100dvh;margin:0;padding:1rem;color:#0f172a;background:#f8fafc}main{max-width:28rem;text-align:center}h1{font-size:1.1rem}a{display:inline-block;margin-top:.5rem;padding:.6rem 1.2rem;border-radius:.5rem;background:#0f172a;color:#fff;text-decoration:none}</style>
</head><body><main>
<h1>Não foi possível entrar no Obra 360</h1>
<p>${escaparHtml(mensagem)}</p>
<a href="${PORTAL_URL}">Voltar ao Portal Inteligência</a>
</main></body></html>`;
  return new NextResponse(html, { status, headers: { ...SEM_CACHE, 'Content-Type': 'text/html; charset=utf-8' } });
}

/** Leva à página guardada antes da ida ao Portal (ou a `/obras`) e apaga o cookie de volta. */
function paraDestino(request: NextRequest, origem: string) {
  const destino = safeReturnPath(request.cookies.get(RETURN_COOKIE)?.value) ?? DEFAULT_DESTINATION;
  return clearReturnCookie(request, NextResponse.redirect(new URL(destino, origem), { status: 303, headers: SEM_CACHE }));
}

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token');
  if (!token) return paginaDeErro(MENSAGENS_PORTAL.semToken, 401);
  const html = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="same-origin"><title>Entrando no Obra 360…</title>
<style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100dvh;margin:0;color:#0f172a}button{font:inherit;padding:.6rem 1.2rem;border-radius:.5rem;border:1px solid #cbd5e1;background:#fff}</style>
</head><body>
<form id="f" method="post" action="/portal-login">
<input type="hidden" name="token" value="${escaparHtml(token)}">
<p>Entrando no Obra 360 pelo Portal Inteligência…</p>
<noscript><button type="submit">Continuar</button></noscript>
</form>
<script>history.replaceState(null,'','/portal-login');document.getElementById('f').submit();</script>
</body></html>`;
  return new NextResponse(html, {
    status: 200,
    headers: { ...SEM_CACHE, ...REFERRER_DA_PAGINA, 'Content-Type': 'text/html; charset=utf-8' },
  });
}

export async function POST(request: NextRequest) {
  const origem = origemPublica(request);
  // Só aceita o envio da própria página do GET: outro site não consegue logar alguém com um token alheio.
  if (request.headers.get('origin') !== origem) return paginaDeErro(MENSAGENS_PORTAL.tokenInvalido, 403);
  let token: FormDataEntryValue | null = null;
  try {
    token = (await request.formData()).get('token');
  } catch {
    return paginaDeErro(MENSAGENS_PORTAL.semToken, 401);
  }

  const supabase = await createServerSupabase();
  // Quem já está logado aqui não é trocado por outra pessoa: um link do Portal de terceiro (mandado por
  // mensagem, por exemplo) não pode pôr o navegador de alguém na conta de outro. A mesma pessoa segue.
  const {
    data: { user: atual },
  } = await supabase.auth.getUser();

  const troca = await trocarTokenDoPortal(token, { origem });
  if (!troca.ok) return paginaDeErro(troca.mensagem, troca.status);
  if (atual) {
    if (atual.email?.toLowerCase() === troca.email) return paraDestino(request, origem);
    return paginaDeErro(MENSAGENS_PORTAL.outraSessao, 409);
  }

  // Sessão criada aqui, nos cookies desta resposta (`verifyOtp` com o `token_hash` do magic link do kit).
  const { data, error } = await supabase.auth.verifyOtp({ token_hash: troca.tokenHash, type: 'magiclink' });
  if (error || data.user?.email?.toLowerCase() !== troca.email) {
    if (!error) await supabase.auth.signOut({ scope: 'local' });
    return paginaDeErro(MENSAGENS_PORTAL.indisponivel, 503);
  }
  return paraDestino(request, origem);
}
