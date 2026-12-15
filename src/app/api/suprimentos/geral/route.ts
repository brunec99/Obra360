import { NextResponse } from 'next/server';
import { SUPPLY_NO_PROFILE_MESSAGE, supplyAccess } from '@/application/use-cases/supply-commands';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { logRouteError } from '@/infrastructure/log';
import { readSupplyPortfolio } from '@/infrastructure/repositories/supabase/supply-portfolio';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
const ROUTE = 'GET /api/suprimentos/geral';

/** Aba "Suprimentos" do Dashboard geral (cronograma de suprimentos, 15/12/2026, regras 1 e 15 do modelo): as
 * contratações de todas as obras ativas liberadas à pessoa, numa leitura só (`readSupplyPortfolio`, que o PDF, o
 * resumo semanal, a aba 0 e a Claudia também usam). Só para quem tem o módulo Suprimentos (chave `compras`; admin e
 * quem desenvolve sempre têm). `canEdit` = o módulo sem o papel consulta. Sem a migração 0078 responde
 * `available: false` (200); a obra cuja leitura falha sai em `failedWorks` sem derrubar as outras. */
export async function GET() {
  const gate = await requireModuleAccess('compras');
  if (gate.error) return gate.error;
  const { access } = gate;
  const profile = access.profile;
  if (!profile) return responseError(SUPPLY_NO_PROFILE_MESSAGE, 403);
  try {
    const body = await readSupplyPortfolio({
      workIds: profile.workIds,
      actorId: profile.id,
      canEdit: supplyAccess(access).canEdit,
      label: ROUTE,
    });
    return NextResponse.json(body, { headers });
  } catch (error) {
    logRouteError(ROUTE, error, { actorId: profile.id });
    return responseError('Não foi possível carregar o cronograma de suprimentos. Tente de novo em instantes.', 500);
  }
}
