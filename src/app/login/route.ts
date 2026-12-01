import { NextResponse, type NextRequest } from 'next/server';
import { createServerSupabase } from '@/infrastructure/auth/supabase-server';
import { DEFAULT_DESTINATION, redirectToPortal, safeReturnPath } from '@/infrastructure/auth/portal-entry';
import { publicOrigin } from '@/infrastructure/public-origin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** `/login?redirect=/caminho` (01/12/2026): o Obra 360 não tem mais tela de login; a entrada é pelo Portal
 * Inteligência (`infrastructure/auth/portal-entry.ts`). O endereço continua existindo para os links antigos
 * (e-mails, "Entrar de novo" das telas de campo, página de privacidade):
 * - com sessão, segue direto para o caminho pedido;
 * - sem sessão, vai ao Portal e guarda o caminho para `/portal-login` trazer a pessoa de volta.
 * Fica fora do proxy (`src/proxy.ts`), por isso confere a sessão sozinho. */
export async function GET(request: NextRequest) {
  const back = safeReturnPath(request.nextUrl.searchParams.get('redirect'));
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) {
    const origin = publicOrigin(request.headers, request.nextUrl.origin, process.env.PUBLIC_SITE_URL);
    return NextResponse.redirect(new URL(back ?? DEFAULT_DESTINATION, origin), { status: 303, headers: { 'Cache-Control': 'no-store' } });
  }
  return redirectToPortal(request, back);
}
