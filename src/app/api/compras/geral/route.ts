import { NextResponse } from 'next/server';
import { hasSectionAccess } from '@/application/module-access';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { logRouteError } from '@/infrastructure/log';
import { readPurchasesPortfolio } from '@/infrastructure/repositories/supabase/purchases-portfolio';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
const ROUTE = 'GET /api/compras/geral';

/** Aba "Compras" do Dashboard geral (central de compras, fase 1, 09/12/2026, regra 15 do modelo): as compras
 * previstas de todas as obras ativas liberadas à pessoa, numa leitura só (`readPurchasesPortfolio`, que o PDF, o
 * resumo semanal e a Claudia também usam). Só para quem tem o módulo `compras` (admin e quem desenvolve sempre
 * têm). Sem a migração 0071 responde `available: false`; a obra cuja leitura falha sai da lista sem derrubar as
 * outras. "Criar card" na aba depende do módulo Quadro de Restrições (`canCreateCards`). */
export async function GET() {
  const gate = await requireModuleAccess('compras');
  if (gate.error) return gate.error;
  const { access } = gate;
  const profile = access.profile;
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  try {
    const body = await readPurchasesPortfolio({
      workIds: profile.workIds,
      actorId: profile.id,
      canCreateCards: hasSectionAccess('restricoes', access),
      canEdit: true,
      label: ROUTE,
    });
    return NextResponse.json(body, { headers });
  } catch (error) {
    logRouteError(ROUTE, error, { actorId: profile.id });
    return responseError('Não foi possível carregar as compras previstas. Tente de novo em instantes.', 502);
  }
}
