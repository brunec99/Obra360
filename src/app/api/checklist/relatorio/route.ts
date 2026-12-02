import { NextResponse, type NextRequest } from 'next/server';
import { getRouteProfile } from '@/infrastructure/auth/supabase-server';
import { parseReportParams, reportAuthorIds, reportRuns } from '@/domain/checklist-report';
import {
  ChecklistUnavailableError,
  findProfileNames,
  findWorkLabel,
  loadChecklistRange,
  signRunsFiles,
} from '@/infrastructure/repositories/supabase/checklist-repository';
import { todayInSaoPaulo } from '@/infrastructure/clock';
import { logRouteError } from '@/infrastructure/log';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** O relatório em PDF do checklist de equipamentos (01/12/2026, para apresentar em fiscalização): as inspeções
 * e as marcas "não se aplica" do período (`de`, `ate`; até um ano), com os filtros de equipamento, checklist e
 * "só não conformidade", já com a assinatura e, com `fotos` (o padrão), as fotos em URLs assinadas por uma hora.
 * Lê quem tem a obra liberada, como o resto da aba (o módulo é conferido pelo proxy, por `/api/checklist`).
 * `authors` leva só o nome de quem registrou pela tela ou tratou; o segredo do link do operador não vai. Sem a
 * migração 0047 responde "indisponível". */
export async function GET(request: NextRequest) {
  const workId = request.nextUrl.searchParams.get('workId') ?? '';
  if (!workId) return responseError('Obra não informada.', 400);
  const profile = await getRouteProfile().catch(() => null);
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  if (!profile.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);
  const today = todayInSaoPaulo();
  const parsed = parseReportParams(request.nextUrl.searchParams, today);
  if (!parsed.ok) return responseError(parsed.error, 400);
  const { options } = parsed;
  try {
    const [data, work] = await Promise.all([
      loadChecklistRange(workId, options.from, options.to, { equipmentId: options.equipmentId, modelId: options.modelId }),
      findWorkLabel(workId),
    ]);
    // Só os registros que entram no PDF ("só não conformidade" se resolve aqui): é só deles que se assinam os
    // arquivos e se buscam os nomes.
    const runs = reportRuns(data, options).groups.flatMap(group => group.runs);
    const [files, authors] = await Promise.all([signRunsFiles(runs, { photos: options.photos }), findProfileNames(reportAuthorIds(runs))]);
    return NextResponse.json(
      {
        available: true,
        ...(work ? { work } : {}),
        today,
        models: data.models,
        equipment: data.equipment.map(e => ({ ...e, publicToken: '' })),
        runs,
        files,
        truncated: data.truncated,
        authors,
      },
      { headers },
    );
  } catch (error) {
    if (error instanceof ChecklistUnavailableError) return NextResponse.json({ available: false }, { headers });
    logRouteError('GET /api/checklist/relatorio', error, { actorId: profile.id, workId });
    return responseError('Não foi possível montar o relatório do checklist de equipamentos.', 502);
  }
}
