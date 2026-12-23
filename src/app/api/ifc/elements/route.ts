import { NextResponse, type NextRequest } from 'next/server';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { getServiceClient } from '@/infrastructure/repositories/supabase/client';

export const runtime = 'nodejs';

// Linhas por página da consulta de elementos (a pessoa escolhe; padrão 50). O Excel de todos os filtrados lê de 5000
// em 5000, como o mapa, para não refazer a conferência de acesso (`versionAccess`) a cada 500 linhas.
const PAGE_SIZES = [25, 50, 100, 250, 500];
const DEFAULT_PAGE = 50;
const EXPORT_PAGE = 5000;
// O mapa alimenta o 3D inteiro de uma vez: paginar de 500 em 500 faria centenas de idas ao
// servidor para um modelo de obra, e cada ida confere de novo o acesso à versão.
const MAP_PAGE = 5000;
// Teto de linhas por resposta da API REST do Supabase, do qual nenhum range escapa.
const CHUNK = 1000;

/** A versão, se o modelo dela é de uma obra da pessoa, lida pelas chaves (22/12/2026). Antes cada chamada (cada
 * lote da gravação, cada página da leitura) lia o snapshot do planejamento de todas as obras da pessoa só para achar
 * uma versão. A regra de acesso é a mesma do snapshot, que já vinha recortado pelas obras da pessoa
 * (`planning_snapshot`): versão de outra obra volta `null`, como "não encontrada". */
async function findVersion(versionId: string, workIds: readonly string[]) {
  const client = getServiceClient();
  const version = await client.from('ifc_model_versions').select('id, model_id').eq('id', versionId).maybeSingle();
  if (version.error) throw new Error(version.error.message);
  if (!version.data) return null;
  const model = await client.from('ifc_models').select('id, work_id').eq('id', version.data.model_id).maybeSingle();
  if (model.error) throw new Error(model.error.message);
  if (!model.data || !workIds.includes(model.data.work_id)) return null;
  return { id: version.data.id as string, modelId: version.data.model_id as string };
}

/** As tabelas transcritas do IFC não entram no snapshot do planejamento: um modelo real tem
 * centenas de milhares de linhas, e o snapshot trafega inteiro a cada comando. Elas são
 * escritas em lote por aqui e lidas paginadas, com a soma feita no banco. */
async function versionAccess(versionId: string) {
  const gate = await requireModuleAccess('ifc', 'federacao');
  if (gate.error) return { error: gate.error };
  const { profile } = gate.access;
  if (!profile) return { error: NextResponse.json({ error: 'Perfil não provisionado. Contate o gestor.' }, { status: 403 }) };
  const version = await findVersion(versionId, profile.workIds);
  if (!version) return { error: NextResponse.json({ error: 'Versão não encontrada.' }, { status: 400 }) };
  return { profile, version };
}

export async function POST(request: NextRequest) {
  let body: { versionId?: unknown; reset?: unknown; finish?: unknown; elements?: unknown; properties?: unknown; quantities?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Corpo da requisição inválido.' }, { status: 400 });
  }
  const versionId = typeof body.versionId === 'string' ? body.versionId : '';
  if (!versionId) return NextResponse.json({ error: 'Versão não informada.' }, { status: 400 });

  const access = await versionAccess(versionId).catch(() => ({
    error: NextResponse.json({ error: 'Falha ao consultar a versão.' }, { status: 502 }),
  }));
  if ('error' in access) return access.error;
  if (access.profile.role === 'viewer') return NextResponse.json({ error: 'Seu perfil permite apenas consulta.' }, { status: 403 });

  const client = getServiceClient();
  const now = new Date().toISOString();
  const rows = <T>(value: unknown) => (Array.isArray(value) ? (value as T[]) : []);

  try {
    // Reextrair substitui o que é daquela versão, para a operação ser idempotente.
    if (body.reset === true) {
      for (const table of ['ifc_properties', 'ifc_quantities', 'ifc_elements']) {
        const { error } = await client.from(table).delete().eq('version_id', versionId);
        if (error) throw new Error(error.message);
      }
    }

    const elements = rows<{
      expressId: number;
      globalId?: string;
      ifcClass: string;
      name?: string;
      objectType?: string;
      storey?: string;
      attributes?: Record<string, unknown>;
    }>(body.elements).map(e => ({
      id: `${versionId}:${e.expressId}`,
      created_at: now,
      version_id: versionId,
      express_id: e.expressId,
      global_id: e.globalId ?? null,
      ifc_class: e.ifcClass,
      name: e.name ?? null,
      object_type: e.objectType ?? null,
      storey: e.storey ?? null,
      attributes: e.attributes ?? {},
    }));
    const properties = rows<{ expressId: number; pset: string; name: string; valueText?: string; valueNumber?: number; unit?: string }>(
      body.properties,
    ).map(p => ({
      id: crypto.randomUUID(),
      created_at: now,
      version_id: versionId,
      express_id: p.expressId,
      pset: p.pset,
      name: p.name,
      value_text: p.valueText ?? null,
      value_number: p.valueNumber ?? null,
      unit: p.unit ?? null,
    }));
    const quantities = rows<{ expressId: number; qset: string; name: string; kind: string; value: number; unit?: string }>(
      body.quantities,
    ).map(q => ({
      id: crypto.randomUUID(),
      created_at: now,
      version_id: versionId,
      express_id: q.expressId,
      qset: q.qset,
      name: q.name,
      kind: q.kind,
      value: q.value,
      unit: q.unit ?? null,
    }));

    if (elements.length) {
      const { error } = await client.from('ifc_elements').upsert(elements, { onConflict: 'id' });
      if (error) throw new Error(error.message);
    }
    if (properties.length) {
      const { error } = await client.from('ifc_properties').insert(properties);
      if (error) throw new Error(error.message);
    }
    if (quantities.length) {
      const { error } = await client.from('ifc_quantities').insert(quantities);
      if (error) throw new Error(error.message);
    }

    if (body.finish === true) {
      const { count, error: countError } = await client
        .from('ifc_elements')
        .select('id', { count: 'exact', head: true })
        .eq('version_id', versionId);
      if (countError) throw new Error(countError.message);
      // A geometria não é contada aqui: ela é um objeto convertido à parte, registrado por
      // /api/ifc/fragments. Esta contagem é da transcrição de dados.
      const { error } = await client
        .from('ifc_model_versions')
        .update({ extracted_at: now, element_rows: count ?? 0 })
        .eq('id', versionId);
      if (error) throw new Error(error.message);
      return NextResponse.json(
        { gravados: { elements: elements.length, properties: properties.length, quantities: quantities.length }, total: count ?? 0 },
        { headers: { 'Cache-Control': 'no-store' } },
      );
    }
    return NextResponse.json(
      { gravados: { elements: elements.length, properties: properties.length, quantities: quantities.length } },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (cause) {
    return NextResponse.json(
      { error: `Falha ao gravar a transcrição do modelo: ${cause instanceof Error ? cause.message : 'erro desconhecido.'}` },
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
  const storey = request.nextUrl.searchParams.get('pavimento');
  const ifcClass = request.nextUrl.searchParams.get('classe');
  const page = Math.max(0, Math.floor(Number(request.nextUrl.searchParams.get('pagina') ?? 0)) || 0);

  try {
    if (request.nextUrl.searchParams.get('resumo') === '1') {
      // O quantitativo é somado no banco: contar no navegador significaria baixar o modelo inteiro
      // e, pior, receber só as primeiras mil linhas que a API REST devolve — uma amostra com cara
      // de total. A função ifc_version_summary (migração 0018) agrupa e devolve o resumo inteiro.
      const { data, error } = await client.rpc('ifc_version_summary', { p_version_id: versionId });
      if (error)
        throw new Error(
          /does not exist/i.test(error.message)
            ? 'A função de resumo não existe no banco: rode a migração 0018_ifc_summary.sql no Supabase.'
            : error.message,
        );
      return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
    }

    // O mapa é a identidade do elemento para as telas 3D: GUID, classe e pavimento. O GUID é o
    // que encontra o item dentro da geometria convertida, e classe e pavimento é o que a regra de
    // vínculo usa para decidir o serviço. Sem GUID o elemento não tem como ser achado lá.
    const mapa = request.nextUrl.searchParams.get('mapa') === '1';
    const colunas = mapa ? 'global_id, ifc_class, name, storey' : 'express_id, global_id, ifc_class, name, object_type, storey';
    const asked = Number(request.nextUrl.searchParams.get('porPagina'));
    const size = mapa
      ? MAP_PAGE
      : request.nextUrl.searchParams.get('exportar') === '1'
        ? EXPORT_PAGE
        : PAGE_SIZES.includes(asked)
          ? asked
          : DEFAULT_PAGE;
    // A página é montada em blocos porque a API REST nunca devolve mais de mil linhas por
    // requisição, qualquer que seja o range pedido. Quem paginasse de mil em mil pelo navegador
    // refaria a conferência de acesso à versão a cada bloco.
    const elementos: unknown[] = [];
    let total = 0;
    for (let taken = 0; taken < size; taken += CHUNK) {
      const wanted = Math.min(CHUNK, size - taken);
      const from = page * size + taken;
      let query = client
        .from('ifc_elements')
        .select(colunas, { count: taken === 0 ? 'exact' : undefined })
        .eq('version_id', versionId);
      if (mapa) query = query.not('global_id', 'is', null);
      if (storey) query = query.eq('storey', storey);
      if (ifcClass) query = query.eq('ifc_class', ifcClass);
      const { data, count, error } = await query.order('express_id').range(from, from + wanted - 1);
      if (error) throw new Error(error.message);
      if (taken === 0) total = count ?? 0;
      elementos.push(...data);
      if (data.length < wanted) break;
    }
    return NextResponse.json({ pagina: page, porPagina: size, total, elementos }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (cause) {
    return NextResponse.json(
      { error: `Falha ao ler a transcrição do modelo: ${cause instanceof Error ? cause.message : 'erro desconhecido.'}` },
      { status: 502 },
    );
  }
}
