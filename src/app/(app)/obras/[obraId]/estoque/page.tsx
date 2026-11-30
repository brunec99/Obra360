import { StockOverview } from '@/modules/estoque/stock-overview';

export const metadata = { title: 'Estoque' };

/** Aba 2.5, Estoque. `?ver=` abre direto numa visão (posicao, movimentacoes, analises, bipar, insumos);
 * a tela confere o valor e cai em Posição quando ele não existe. */
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ obraId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ obraId }, raw] = await Promise.all([params, searchParams]);
  return <StockOverview workId={obraId} initialView={typeof raw.ver === 'string' ? raw.ver : undefined} />;
}
