import { NextResponse } from 'next/server';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { getServiceClient } from '@/infrastructure/repositories/supabase/client';

export const runtime = 'nodejs';

const MAX_NAME = 80;

/** Um IFC passa de dezenas de MB e estouraria o limite de corpo da requisição do servidor:
 * o navegador envia o arquivo direto ao Storage com a URL assinada devolvida aqui, e só
 * depois registra a versão pelo /api/planning/commands. A chave de serviço nunca sai do servidor. */
export async function POST(request: Request) {
  const gate = await requireModuleAccess('ifc', 'federacao');
  if (gate.error) return gate.error;
  const { profile } = gate.access;
  if (!profile) return NextResponse.json({ error: 'Perfil não provisionado. Contate o gestor.' }, { status: 403 });
  if (profile.role === 'viewer') return NextResponse.json({ error: 'Seu perfil permite apenas consulta.' }, { status: 403 });

  let body: { modelId?: unknown; fileName?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Corpo da requisição inválido.' }, { status: 400 });
  }
  const modelId = typeof body?.modelId === 'string' ? body.modelId.trim() : '';
  const fileName = typeof body?.fileName === 'string' ? body.fileName.trim() : '';
  if (!modelId) return NextResponse.json({ error: 'Modelo não informado.' }, { status: 400 });
  // Dois tipos sobem por aqui: o .ifc original, que é opcional, e o .frag com a geometria
  // convertida, que é o que as telas 3D leem. Nada além disso entra no bucket.
  if (!fileName || !/\.(ifc|frag)$/i.test(fileName))
    return NextResponse.json({ error: 'O repositório aceita apenas arquivos .ifc e a geometria convertida .frag.' }, { status: 400 });

  // O modelo, lido pela chave (22/12/2026). Antes vinha o snapshot do planejamento de todas as obras da pessoa
  // (megabytes) só para achar um modelo. A regra de acesso é a mesma do snapshot, que já vinha recortado pelas obras
  // da pessoa (`planning_snapshot`): modelo de outra obra responde "não encontrado".
  const client = getServiceClient();
  let model: { id: string; workId: string } | null = null;
  try {
    const read = await client.from('ifc_models').select('id, work_id').eq('id', modelId).maybeSingle();
    if (read.error) throw new Error(read.error.message);
    if (read.data) model = { id: read.data.id as string, workId: read.data.work_id as string };
  } catch {
    return NextResponse.json({ error: 'Falha ao consultar os modelos da obra.' }, { status: 502 });
  }
  if (!model || !profile.workIds.includes(model.workId)) return NextResponse.json({ error: 'Modelo não encontrado.' }, { status: 400 });

  // O caminho vem da obra e do modelo já validados; do nome enviado sobra só um sufixo saneado.
  const safeName = fileName.replace(/[^A-Za-z0-9._-]/g, '_').slice(-MAX_NAME);
  const path = `${model.workId}/${model.id}/${crypto.randomUUID()}-${safeName}`;

  const { data, error } = await client.storage.from('ifc').createSignedUploadUrl(path);
  if (error || !data) return NextResponse.json({ error: 'Não foi possível liberar o envio do arquivo. Tente novamente.' }, { status: 502 });
  return NextResponse.json({ path: data.path, signedUrl: data.signedUrl, token: data.token }, { headers: { 'Cache-Control': 'no-store' } });
}
