import { NextResponse, type NextRequest } from 'next/server';
import { getRouteProfile } from '@/infrastructure/auth/supabase-server';
import {
  listEnterprises,
  SiengeError,
  siengeAccountConfigured,
  siengeNotConfiguredMessage,
} from '@/infrastructure/integrations/sienge/client';
import { DEFAULT_SIENGE_ACCOUNT, isSiengeAccount } from '@/domain/sienge-account';
import { logRouteError } from '@/infrastructure/log';

export const runtime = 'nodejs';
export const maxDuration = 60;
const headers = { 'Cache-Control': 'no-store' };
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** Empreendimentos do Sienge (23/11/2026), para o administrador escolher o da obra na seção
 * "Orçamento do Sienge" das Configurações da obra. Só código e nome; só o administrador lê.
 *
 * `?account=dreamis` (05/12/2026) lista os do Sienge da Dreamis (Tauá); sem o parâmetro, os da ATR, como
 * sempre. A lista não fica guardada no servidor: cada pedido lê a conta pedida, então as duas não se
 * misturam. Conta sem as variáveis no servidor responde 503 com a frase de "não configurado" dela. */
export async function GET(request: NextRequest) {
  const profile = await getRouteProfile();
  if (profile?.role !== 'admin') return fail('Só o administrador liga a obra ao Sienge.', 403);
  const account = request.nextUrl.searchParams.get('account') || DEFAULT_SIENGE_ACCOUNT;
  if (!isSiengeAccount(account)) return fail('Conta do Sienge inválida.', 400);
  if (!siengeAccountConfigured(account)) return fail(siengeNotConfiguredMessage(account), 503);
  try {
    return NextResponse.json({ enterprises: await listEnterprises(account) }, { headers });
  } catch (cause) {
    if (cause instanceof SiengeError) return fail(cause.message, cause.status);
    logRouteError('GET /api/sienge/enterprises', cause, { actorId: profile.id, account });
    return fail('Não foi possível ler os empreendimentos do Sienge.', 502);
  }
}
