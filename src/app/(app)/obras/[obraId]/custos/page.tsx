import { redirect } from 'next/navigation';
import { hasSectionAccess } from '@/application/module-access';
import { getRouteAccess } from '@/infrastructure/auth/supabase-server';
import { CostControlOverview } from '@/modules/custos/cost-control-overview';
export const metadata = { title: 'Controle de custos' };
/** Aba 2.1, Controle de custos (19/12/2026). Liberada por pessoa: o proxy já desvia quem não tem o módulo; a página
 * confere de novo. */
export default async function Page({ params }: { params: Promise<{ obraId: string }> }) {
  const { obraId } = await params;
  if (!hasSectionAccess('custos', await getRouteAccess())) redirect(`/obras/${encodeURIComponent(obraId)}/dashboard`);
  return <CostControlOverview workId={obraId} />;
}
