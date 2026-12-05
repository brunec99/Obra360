import { NextResponse, type NextRequest } from 'next/server';
import { parseSelectionRequest } from '@/domain/orcamento-models';
import {
  listModels,
  orcamentoAccess,
  readSelectionByFilter,
  readSelectionByIds,
  SelectionTooLarge,
} from '@/infrastructure/orcamento/ifc-models';

export const runtime = 'nodejs';

/**
 * Vários elementos de uma vez, com as somas dos quantitativos: os clicados com Shift (ou Ctrl/⌘) no 3D, ou os que
 * passam no filtro (grupo, pavimento, texto) nas disciplinas ligadas. Só leitura. É POST porque a lista de elementos
 * clicados não cabe numa URL; a autorização é a mesma das outras rotas, e todo modelo pedido precisa ser da obra.
 */
export async function POST(request: NextRequest) {
  const headers = { 'Cache-Control': 'no-store' };
  const parsed = parseSelectionRequest(await request.json().catch(() => null));
  if (typeof parsed === 'string') return NextResponse.json({ error: parsed }, { status: 400, headers });
  const access = await orcamentoAccess(parsed.workId);
  if (access.error) return access.error;
  if (!access.obra) return NextResponse.json({ error: 'Esta obra não tem modelos no Orçamento 4D.' }, { status: 404, headers });
  try {
    const allowed = new Set((await listModels(access.obra.id)).map(model => model.id));
    const requested = parsed.items ? Object.keys(parsed.items) : parsed.filter.models;
    if (requested.some(id => !allowed.has(id)))
      return NextResponse.json({ error: 'Modelo não encontrado nesta obra.' }, { status: 404, headers });
    const selection = parsed.items ? await readSelectionByIds(parsed.items) : await readSelectionByFilter(parsed.filter);
    return NextResponse.json(selection, { headers });
  } catch (cause) {
    if (cause instanceof SelectionTooLarge) return NextResponse.json({ error: cause.message }, { status: 422, headers });
    return NextResponse.json(
      { error: `Falha ao ler os elementos: ${cause instanceof Error ? cause.message : 'erro desconhecido.'}` },
      { status: 502, headers },
    );
  }
}
