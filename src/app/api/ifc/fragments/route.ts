import { NextResponse, type NextRequest } from 'next/server';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { getServiceClient } from '@/infrastructure/repositories/supabase/client';
import { IFC_PATH_INVALIDO, isIfcStoragePathOf } from '@/domain/ifc-storage';

export const runtime = 'nodejs';

/** A versão e o modelo dela, lidos pelas chaves (22/12/2026). Antes cada chamada lia o snapshot do planejamento de
 * todas as obras da pessoa (megabytes) só para achar uma versão; o visualizador faz uma chamada por modelo aberto.
 * A regra de acesso é a mesma do snapshot, que já vinha recortado pelas obras da pessoa (`planning_snapshot`): a
 * versão só existe para quem tem a obra do modelo dela. Versão de outra obra volta `null`, como "não encontrada". */
async function findVersion(versionId: string, workIds: readonly string[]) {
  const client = getServiceClient();
  const version = await client.from('ifc_model_versions').select('id, model_id').eq('id', versionId).maybeSingle();
  if (version.error) throw new Error(version.error.message);
  if (!version.data) return null;
  const model = await client.from('ifc_models').select('id, work_id').eq('id', version.data.model_id).maybeSingle();
  if (model.error) throw new Error(model.error.message);
  if (!model.data || !workIds.includes(model.data.work_id)) return null;
  return {
    version: { id: version.data.id as string, modelId: version.data.model_id as string },
    model: { id: model.data.id as string, workId: model.data.work_id as string },
  };
}

/** A geometria convertida (Fragments) de cada versão: o ponteiro para o objeto no Storage. Fica
 * fora do snapshot do planejamento porque quem a escreve é a ingestão, não o comando — e o
 * snapshot trafega inteiro a cada comando, então um commit concorrente apagaria o ponteiro. */
async function versionAccess(versionId: string) {
  const gate = await requireModuleAccess('ifc', 'federacao');
  if (gate.error) return { error: gate.error };
  const { profile } = gate.access;
  if (!profile) return { error: NextResponse.json({ error: 'Perfil não provisionado. Contate o gestor.' }, { status: 403 }) };
  const found = await findVersion(versionId, profile.workIds);
  if (!found) return { error: NextResponse.json({ error: 'Versão não encontrada.' }, { status: 400 }) };
  return { profile, ...found };
}

export async function POST(request: NextRequest) {
  let body: { versionId?: unknown; storagePath?: unknown; byteSize?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Corpo da requisição inválido.' }, { status: 400 });
  }
  const versionId = typeof body.versionId === 'string' ? body.versionId : '';
  const storagePath = typeof body.storagePath === 'string' ? body.storagePath.trim() : '';
  const byteSize = Number(body.byteSize);
  if (!versionId) return NextResponse.json({ error: 'Versão não informada.' }, { status: 400 });
  if (!storagePath) return NextResponse.json({ error: 'Caminho da geometria não informado.' }, { status: 400 });
  if (!Number.isFinite(byteSize) || byteSize <= 0) return NextResponse.json({ error: 'Geometria convertida vazia.' }, { status: 400 });

  const access = await versionAccess(versionId).catch(() => ({
    error: NextResponse.json({ error: 'Falha ao consultar a versão.' }, { status: 502 }),
  }));
  if ('error' in access) return access.error;
  if (access.profile.role === 'viewer') return NextResponse.json({ error: 'Seu perfil permite apenas consulta.' }, { status: 403 });
  // Só o caminho que o upload-url gerou para ESTE modelo: outro caminho seria assinado (e o anterior apagado)
  // com a chave de serviço, mesmo sendo de outra obra.
  if (!isIfcStoragePathOf(storagePath, access.model, 'frag')) return NextResponse.json({ error: IFC_PATH_INVALIDO }, { status: 400 });

  const client = getServiceClient();
  try {
    // Reconverter troca o ponteiro; o objeto antigo sai do bucket para não ficar pago e órfão.
    const { data: current } = await client.from('ifc_fragments').select('storage_path').eq('version_id', versionId).maybeSingle();
    const { error } = await client
      .from('ifc_fragments')
      .upsert(
        { version_id: versionId, created_at: new Date().toISOString(), storage_path: storagePath, byte_size: byteSize },
        { onConflict: 'version_id' },
      );
    if (error) throw new Error(error.message);
    if (current?.storage_path && current.storage_path !== storagePath) await client.storage.from('ifc').remove([current.storage_path]);
    return NextResponse.json({ versionId, byteSize }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (cause) {
    return NextResponse.json(
      { error: `Falha ao registrar a geometria convertida: ${cause instanceof Error ? cause.message : 'erro desconhecido.'}` },
      { status: 502 },
    );
  }
}

export async function GET(request: NextRequest) {
  const versionId = request.nextUrl.searchParams.get('versionId') ?? '';
  if (!versionId) return NextResponse.json({ error: 'Versão não informada.' }, { status: 400 });
  const access = await versionAccess(versionId).catch(() => ({
    error: NextResponse.json({ error: 'Falha ao consultar a versão.' }, { status: 502 }),
  }));
  if ('error' in access) return access.error;

  const client = getServiceClient();
  try {
    const { data, error } = await client.from('ifc_fragments').select('storage_path, byte_size').eq('version_id', versionId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data)
      return NextResponse.json(
        { error: 'Esta versão ainda não tem geometria convertida. Reenvie o modelo em Modelos IFC para gerá-la.' },
        { status: 404 },
      );
    // Segunda barreira: um registro de outra obra nunca é assinado, mesmo que tenha entrado antes da conferência.
    if (!isIfcStoragePathOf(data.storage_path, access.model)) return NextResponse.json({ error: IFC_PATH_INVALIDO }, { status: 409 });
    const signed = await client.storage.from('ifc').createSignedUrl(data.storage_path, 60 * 30);
    if (signed.error || !signed.data) throw new Error('não foi possível abrir a geometria convertida.');
    return NextResponse.json(
      { url: signed.data.signedUrl, byteSize: Number(data.byte_size) },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (cause) {
    return NextResponse.json(
      { error: `Falha ao ler a geometria convertida: ${cause instanceof Error ? cause.message : 'erro desconhecido.'}` },
      { status: 502 },
    );
  }
}
