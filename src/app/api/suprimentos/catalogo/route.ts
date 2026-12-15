import { NextResponse } from 'next/server';
import { SUPPLY_NO_PROFILE_MESSAGE, supplyAccess } from '@/application/use-cases/supply-commands';
import { SUPPLY_MIGRATION_MESSAGE } from '@/domain/supply';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { logRouteError } from '@/infrastructure/log';
import {
  loadPeopleNames,
  loadSupplyCatalog,
  loadSupplyWorks,
  SupplyUnavailableError,
} from '@/infrastructure/repositories/supabase/supply-repository';
import type { SupplyCatalogResponse } from '@/modules/suprimentos/api';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
const ROUTE = 'GET /api/suprimentos/catalogo';

/** O catálogo sem a conta (cronograma de suprimentos, 15/12/2026): Configurações › Suprimentos e › Macrofluxo padrão
 * e o editor de fluxo da Linha de Balanço. Atividades padrão, insumos, insumos por atividade e lead times por obra,
 * mais as obras ativas liberadas à pessoa e os nomes de quem gravou. Lê quem tem o módulo Suprimentos ou o Longo
 * prazo; só quem tem Suprimentos, sem ser consulta, edita (`canEdit`). Sem a 0078 responde `available: false` (200). */
export async function GET() {
  const gate = await requireModuleAccess('compras', 'longo-prazo');
  if (gate.error) return gate.error;
  const { access } = gate;
  const profile = access.profile;
  if (!profile) return responseError(SUPPLY_NO_PROFILE_MESSAGE, 403);
  try {
    const [catalog, works] = await Promise.all([loadSupplyCatalog(), loadSupplyWorks(profile.workIds)]);
    const people = await loadPeopleNames([
      ...catalog.items.map(i => i.updatedBy),
      ...catalog.activities.map(a => a.updatedBy),
      ...catalog.overrides.map(o => o.updatedBy),
    ]);
    const body: SupplyCatalogResponse = { available: true, catalog, works, canEdit: supplyAccess(access).canEdit, people };
    return NextResponse.json(body, { headers });
  } catch (error) {
    if (error instanceof SupplyUnavailableError)
      return NextResponse.json({ available: false, message: SUPPLY_MIGRATION_MESSAGE } satisfies SupplyCatalogResponse, { headers });
    logRouteError(ROUTE, error, { actorId: profile.id });
    return responseError('Não foi possível carregar os cadastros de suprimentos. Tente de novo em instantes.', 500);
  }
}
