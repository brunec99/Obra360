import { NextResponse, type NextRequest } from 'next/server';
import { getRouteProfile } from '@/infrastructure/auth/supabase-server';
import { atrSiengeBuildingId } from '@/domain/sienge-account';
import {
  contractorKey,
  planContractorLinks,
  WORK_CONTRACTORS_MESSAGES,
  type WorkContractorCommand,
  type WorkContractorsResponse,
} from '@/domain/hub-contractors';
import { readHubContractors } from '@/infrastructure/integrations/fvs/hub-contractors';
import { loadSiengeLink } from '@/infrastructure/repositories/supabase/daily-report-repository';
import { loadWorkBasics } from '@/infrastructure/repositories/supabase/presence-repository';
import {
  loadContractorLinks,
  loadWorkCompanies,
  saveContractorLinks,
  WorkContractorsUnavailableError,
} from '@/infrastructure/repositories/supabase/work-contractors-repository';
import { parseWorkContractorCommand } from '@/application/use-cases/work-contractors';
import { commandContext } from '@/infrastructure/clock';
import { logRouteError } from '@/infrastructure/log';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** Empreiteiros da obra ligados ao cadastro único do Hub (10/12/2026, etapa 2; modelo "Empreiteiros ligados ao
 * portal"). Fica nas Configurações da obra, abertas a quem tem a obra, como os "Locais da obra": lê quem tem a obra;
 * liga e desliga quem tem a obra e não é Consulta. A lista do Hub vem da consulta da FVS no servidor (chave nunca no
 * navegador, cache de 10 minutos; `?fresh=1` relê). As ligações moram em `work_contractors` (migração 0074). */

async function hubFor(workId: string, fresh: boolean) {
  const [basics, siengeBuildingId] = await Promise.all([
    loadWorkBasics(workId),
    loadSiengeLink(workId).then(atrSiengeBuildingId, () => null),
  ]);
  if (!basics) return null;
  return readHubContractors({ name: basics.name, code: basics.code, siengeBuildingId }, { fresh });
}

async function view(workId: string, fresh = false): Promise<WorkContractorsResponse | null> {
  const [stored, hub] = await Promise.all([loadContractorLinks(workId), hubFor(workId, fresh)]);
  if (!hub) return null;
  return { available: stored.available, links: stored.links, hub };
}

export async function GET(request: NextRequest) {
  const workId = request.nextUrl.searchParams.get('workId') ?? '';
  if (!workId) return responseError('Obra não informada.', 400);
  const profile = await getRouteProfile().catch(() => null);
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  if (!profile.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);
  try {
    const body = await view(workId, request.nextUrl.searchParams.get('fresh') === '1');
    if (!body) return responseError('Obra não encontrada.', 404);
    return NextResponse.json(body, { headers });
  } catch (error) {
    logRouteError('GET /api/work-contractors', error, { actorId: profile.id, workId });
    return responseError('Não foi possível ler os empreiteiros ligados ao Hub.', 502);
  }
}

/** Um comando por requisição; devolve a situação já atualizada (com a lista do Hub do cache). */
export async function POST(request: Request) {
  const profile = await getRouteProfile().catch(() => null);
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  if (profile.role === 'viewer') return responseError('Seu perfil permite apenas consulta.', 403);
  let command: WorkContractorCommand;
  try {
    command = parseWorkContractorCommand(await request.json().catch(() => null));
  } catch (error) {
    return responseError(error instanceof Error ? error.message : 'Comando inválido.', 400);
  }
  const { workId } = command;
  if (!profile.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);
  try {
    const companies = await loadWorkCompanies(workId);
    if (command.type === 'unlink_contractor') {
      await saveContractorLinks(workId, { deleteKeys: [contractorKey(command.company)], liveCompanies: companies });
    } else {
      const [stored, hub] = await Promise.all([loadContractorLinks(workId), hubFor(workId, false)]);
      if (!stored.available) return responseError(WORK_CONTRACTORS_MESSAGES.migration, 503);
      if (!hub) return responseError('Obra não encontrada.', 404);
      if (hub.status !== 'ok') return responseError(hub.message, 503);
      const pairs = command.type === 'link_contractor' ? [{ company: command.company, hubId: command.hubId }] : command.links;
      const context = commandContext(profile.id);
      let upserts;
      try {
        ({ upserts } = planContractorLinks(stored.links, pairs, {
          workId,
          companies,
          hub: hub.contractors,
          actorId: context.actorId,
          now: context.now,
        }));
      } catch (error) {
        return responseError(error instanceof Error ? error.message : 'Ligação inválida.', 400);
      }
      await saveContractorLinks(workId, { upserts, liveCompanies: companies });
    }
    const body = await view(workId);
    if (!body) return responseError('Obra não encontrada.', 404);
    return NextResponse.json(body, { headers });
  } catch (error) {
    if (error instanceof WorkContractorsUnavailableError) return responseError(WORK_CONTRACTORS_MESSAGES.migration, 503);
    logRouteError('POST /api/work-contractors', error, { actorId: profile.id, workId, type: command.type });
    return responseError('Não foi possível gravar a ligação. Tente novamente.', 502);
  }
}
