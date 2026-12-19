import { NextResponse, type NextRequest } from 'next/server';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import {
  CostControlNotLinkedError,
  CostControlUnavailableError,
  CostRefreshTooSoonError,
  refreshCostControl,
  type CostControlResponse,
} from '@/infrastructure/repositories/supabase/cost-control-repository';
import { LobUnavailableError } from '@/infrastructure/repositories/supabase/lob-repository';
import { SiengeError } from '@/infrastructure/integrations/sienge/client';
import { logRouteError } from '@/infrastructure/log';

export const runtime = 'nodejs';
// O orçamento de uma obra grande (o do Atmos tem cerca de 11 mil linhas) são dezenas de páginas REST, antes da
// chamada de dados em massa das parcelas.
export const maxDuration = 300;
const headers = { 'Cache-Control': 'no-store' };
const fail = (error: string, status: number, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ error, ...extra }, { status, headers });

/** "Atualizar do Sienge" da aba 2.1, Controle de custos (19/12/2026). Corpo `{ workId }`. Lê no Sienge da conta da obra
 * (ATR ou Dreamis, `loadSiengeLink`) o orçamento atual e as parcelas do contas a pagar do empreendimento ligado, grava a
 * foto do dia (`source` manual, migração 0081) e devolve a tela, no mesmo formato do `GET /api/custos`.
 *
 * A cota diária do bulk-data é pequena: no máximo uma leitura por hora por obra (429 com `nextRefreshAt`). Recusa
 * também obra sem empreendimento ligado (400), conta sem as variáveis no servidor (503) e o papel consulta (403), que
 * só vê. Quem tem o módulo "custos" e a obra lê. */
export async function POST(request: NextRequest) {
  const gate = await requireModuleAccess('custos');
  if (gate.error) return gate.error;
  const profile = gate.access.profile;
  if (!profile) return fail('Perfil não provisionado. Contate o gestor.', 403);
  if (profile.role === 'viewer') return fail('Seu perfil permite apenas consulta.', 403);
  const body = (await request.json().catch(() => null)) as { workId?: unknown } | null;
  const workId = typeof body?.workId === 'string' ? body.workId.trim() : '';
  if (!workId) return fail('Obra não informada.', 400);
  if (!profile.workIds.includes(workId)) return fail('Você não tem acesso a esta obra.', 403);
  try {
    const view = await refreshCostControl(workId, profile.id, 'manual');
    return NextResponse.json({ available: true, canRefresh: true, ...view } satisfies CostControlResponse, { headers });
  } catch (error) {
    if (error instanceof CostRefreshTooSoonError) return fail(error.message, 429, { nextRefreshAt: error.nextRefreshAt });
    if (error instanceof CostControlNotLinkedError) return fail(error.message, 400, { reason: 'not-linked' });
    if (error instanceof CostControlUnavailableError || error instanceof LobUnavailableError) return fail(error.message, 503);
    if (error instanceof SiengeError) {
      if (error.status >= 500)
        logRouteError('POST /api/custos/atualizar', error, { actorId: profile.id, workId, upstream: error.upstream });
      return fail(error.message, error.status);
    }
    logRouteError('POST /api/custos/atualizar', error, { actorId: profile.id, workId });
    return fail('Não foi possível ler o Sienge agora. Tente de novo em instantes.', 502);
  }
}
