import { redirect } from 'next/navigation';
import { hasSectionAccess } from '@/application/module-access';
import { getRouteAccess } from '@/infrastructure/auth/supabase-server';
import { dashboardTabsFor } from '@/modules/dashboard/dashboard-tabs';
import { SupplyPortfolio } from '@/modules/dashboard/suprimentos/supply-portfolio';
import { parseSupplyParams } from '@/modules/dashboard/suprimentos/supply-view';

export const metadata = { title: 'Suprimentos · Dashboard geral' };

/** Aba "Suprimentos" do Dashboard geral (cronograma de suprimentos, 15/12/2026, modelo aprovado, regra 1): as
 * contratações de todas as obras liberadas à pessoa, calculadas da Linha de Balanço pelo macrofluxo padrão, em
 * cronograma (Gantt por insumo) ou lista. Só para quem tem o módulo `compras` (rotulado Suprimentos; admin e quem
 * desenvolve sempre têm); os demais voltam para a aba Obras. A rota /api/suprimentos/geral repete a conferência e
 * recorta as obras. Filtros e visão vêm da URL (`supply-view.ts`). */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await getRouteAccess();
  if (!hasSectionAccess('compras', access)) redirect('/dashboard');
  return <SupplyPortfolio initial={parseSupplyParams(await searchParams)} tabs={dashboardTabsFor(access)} />;
}
