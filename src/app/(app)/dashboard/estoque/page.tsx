import { redirect } from 'next/navigation';
import { hasSectionAccess } from '@/application/module-access';
import { getRouteAccess } from '@/infrastructure/auth/supabase-server';
import { dashboardTabsFor } from '@/modules/dashboard/dashboard-tabs';
import { StockPortfolio } from '@/modules/dashboard/estoque/stock-portfolio';

export const metadata = { title: 'Estoque · Dashboard geral' };

/** Aba "Estoque" do Dashboard geral (30/11/2026, modelo aprovado "Dashboard geral — estoque por obra"): o saldo de
 * cada insumo em cada almoxarifado, lado a lado, nas obras liberadas à pessoa. Só para quem tem o módulo `estoque`
 * (admin e quem desenvolve sempre têm); os demais voltam para a aba Obras, como na aba Acessos. A rota
 * /api/estoque/geral repete a conferência e recorta as obras. */
export default async function Page() {
  const access = await getRouteAccess();
  if (!hasSectionAccess('estoque', access)) redirect('/dashboard');
  return <StockPortfolio tabs={dashboardTabsFor(access)} />;
}
