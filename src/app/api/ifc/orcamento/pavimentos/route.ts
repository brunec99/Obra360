import { NextResponse, type NextRequest } from 'next/server';
import { listModels, listStoreys, orcamentoAccess } from '@/infrastructure/orcamento/ifc-models';

export const runtime = 'nodejs';

/** Pavimentos dos modelos do Orçamento 4D desta obra, com a elevação do IFC: os níveis no 3D, o recorte de um
 * pavimento a outro e a ordem das tabelas por pavimento. */
export async function GET(request: NextRequest) {
  const access = await orcamentoAccess(request.nextUrl.searchParams.get('workId') ?? '');
  if (access.error) return access.error;
  const headers = { 'Cache-Control': 'no-store' };
  if (!access.obra) return NextResponse.json({ storeys: [] }, { headers });
  try {
    const models = await listModels(access.obra.id);
    return NextResponse.json({ storeys: await listStoreys(models.map(model => model.id)) }, { headers });
  } catch (cause) {
    return NextResponse.json(
      { error: `Falha ao ler os pavimentos: ${cause instanceof Error ? cause.message : 'erro desconhecido.'}` },
      { status: 502, headers },
    );
  }
}
