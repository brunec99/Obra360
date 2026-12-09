import { redirect } from 'next/navigation';
import { hasSectionAccess } from '@/application/module-access';
import { getRouteAccess } from '@/infrastructure/auth/supabase-server';
import { PurchasesPortfolio } from '@/modules/dashboard/compras/purchases-portfolio';
import { parsePurchasesParams } from '@/modules/dashboard/compras/purchases-view';
import { dashboardTabsFor } from '@/modules/dashboard/dashboard-tabs';

export const metadata = { title: 'Compras · Dashboard geral' };

/** Aba "Compras" do Dashboard geral (central de compras, fase 1, 09/12/2026, modelo aprovado "Central de compras ·
 * fase 1", regra 1): as compras previstas de todas as obras liberadas à pessoa, calculadas da Linha de Balanço, com o
 * card do Quadro de Restrições de cada uma, e a tela "Ligar serviços". Só para quem tem o módulo `compras` (admin e
 * quem desenvolve sempre têm); os demais voltam para a aba Obras, como nas abas Estoque e Acessos. A rota
 * /api/compras/geral repete a conferência e recorta as obras. Filtros e tela vêm da URL (`purchases-view.ts`). */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await getRouteAccess();
  if (!hasSectionAccess('compras', access)) redirect('/dashboard');
  return <PurchasesPortfolio initial={parsePurchasesParams(await searchParams)} tabs={dashboardTabsFor(access)} />;
}
