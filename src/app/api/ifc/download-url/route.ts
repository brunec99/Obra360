import { NextResponse, type NextRequest } from 'next/server';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { getServiceClient } from '@/infrastructure/repositories/supabase/client';
import { IFC_PATH_INVALIDO, isIfcStoragePathOf } from '@/domain/ifc-storage';

export const runtime = 'nodejs';

const EXPIRES_IN = 120;

/** O bucket é privado: o visualizador busca o arquivo com esta URL de curta duração,
 * sem que o navegador conheça a chave de serviço nem o bucket. */
export async function GET(request: NextRequest) {
  const gate = await requireModuleAccess('ifc', 'federacao');
  if (gate.error) return gate.error;
  const { profile } = gate.access;
  if (!profile) return NextResponse.json({ error: 'Perfil não provisionado. Contate o gestor.' }, { status: 403 });

  const versionId = request.nextUrl.searchParams.get('versionId');
  if (!versionId) return NextResponse.json({ error: 'Versão não informada.' }, { status: 400 });

  // A versão e o modelo dela, lidos pelas chaves (22/12/2026). Antes vinha o snapshot do planejamento de todas as
  // obras da pessoa (megabytes) só para achar uma versão. A regra de acesso é a mesma do snapshot, que já vinha
  // recortado pelas obras da pessoa (`planning_snapshot`): versão de outra obra responde "não encontrada".
  const client = getServiceClient();
  let version: { storagePath: string | null } | null = null;
  let model: { id: string; workId: string } | null = null;
  try {
    const versionRead = await client.from('ifc_model_versions').select('id, model_id, storage_path').eq('id', versionId).maybeSingle();
    if (versionRead.error) throw new Error(versionRead.error.message);
    if (versionRead.data) {
      version = { storagePath: (versionRead.data.storage_path as string | null) ?? null };
      const modelRead = await client.from('ifc_models').select('id, work_id').eq('id', versionRead.data.model_id).maybeSingle();
      if (modelRead.error) throw new Error(modelRead.error.message);
      if (modelRead.data) model = { id: modelRead.data.id as string, workId: modelRead.data.work_id as string };
    }
  } catch {
    return NextResponse.json({ error: 'Falha ao consultar as versões do modelo.' }, { status: 502 });
  }
  if (!version || (model && !profile.workIds.includes(model.workId)))
    return NextResponse.json({ error: 'Versão não encontrada.' }, { status: 400 });
  if (!model) return NextResponse.json({ error: 'Modelo não encontrado.' }, { status: 400 });
  if (!version.storagePath)
    return NextResponse.json(
      { error: 'Esta versão não tem o arquivo guardado — ela vale pelas tabelas transcritas, que é o que as telas leem.' },
      { status: 400 },
    );

  // Só assina arquivo que mora na pasta deste modelo (ver domain/ifc-storage.ts).
  if (!isIfcStoragePathOf(version.storagePath, model)) return NextResponse.json({ error: IFC_PATH_INVALIDO }, { status: 409 });

  const { data, error } = await client.storage.from('ifc').createSignedUrl(version.storagePath, EXPIRES_IN);
  if (error || !data) return NextResponse.json({ error: 'Não foi possível abrir o arquivo do modelo. Tente novamente.' }, { status: 502 });
  return NextResponse.json({ url: data.signedUrl }, { headers: { 'Cache-Control': 'no-store' } });
}
