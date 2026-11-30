import { StockLabels } from '@/modules/estoque/labels-print';

export const metadata = { title: 'Etiquetas do estoque' };

/** Etiquetas com o QR de cada insumo da obra, para imprimir e colar na prateleira. Fora do layout do
 * sistema; o login segue exigido pelo proxy e o acesso à obra, por `/api/estoque`. `?insumo=<id>` imprime
 * uma só. */
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ obraId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ obraId }, raw] = await Promise.all([params, searchParams]);
  const only = typeof raw.insumo === 'string' ? raw.insumo : undefined;
  return <StockLabels workId={obraId} only={only} />;
}
