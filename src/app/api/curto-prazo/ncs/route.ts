import { NextResponse, type NextRequest } from 'next/server';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { atrSiengeBuildingId } from '@/domain/sienge-account';
import type { FvsNcsResponse } from '@/domain/fvs-ncs';
import { readFvsNcs } from '@/infrastructure/integrations/fvs/ncs';
import { loadSiengeLink } from '@/infrastructure/repositories/supabase/daily-report-repository';
import { loadWorkBasics } from '@/infrastructure/repositories/supabase/presence-repository';
import { loadContractorLinks } from '@/infrastructure/repositories/supabase/work-contractors-repository';
import { logRouteError } from '@/infrastructure/log';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** As NCs da FVS da obra para o painel "NCs da FVS" da planilha do curto prazo (09/12/2026, etapa 1 da proposta ao
 * Thiago e ao Wissner). Só leitura: a chave da consulta fica no servidor, e a rota devolve o formato `FvsNcsResponse`
 * (`domain/fvs-ncs.ts`): as NCs abertas com empreiteiro, local, serviço, severidade e prazo, mais as encerradas em
 * forma compacta, para a linha ligada mostrar "NC resolvida na FVS". `?fresh=1` ignora o cache de 2 minutos.
 *
 * Quem pode ler é quem tem o módulo do curto prazo e a obra: o mesmo crivo da rota de locais. A obra da FVS é
 * encontrada pelo empreendimento do Sienge da ATR, pela sigla ou pelo nome (regra de `matchFvsWork`); obra de outra
 * conta do Sienge (Tauá, na Dreamis) casa pela sigla. Sem chave no servidor ou obra sem correspondente, responde
 * `available: false` com o motivo, e a planilha mostra o aviso no lugar da lista. Desde a etapa 2 (10/12/2026) a
 * resposta leva também as empresas da obra ligadas ao Hub (`work_contractors`), lidas do banco a cada pedido. */
export async function GET(request: NextRequest) {
  const workId = request.nextUrl.searchParams.get('workId') ?? '';
  if (!workId) return responseError('Obra não informada.', 400);
  const fresh = request.nextUrl.searchParams.get('fresh') === '1';
  const gate = await requireModuleAccess('curto-prazo');
  if (gate.error) return gate.error;
  // O perfil é o que a conferência do módulo acabou de ler (22/12/2026): `getRouteProfile()` aqui lia `profiles` de novo.
  const { profile } = gate.access;
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  if (!profile.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);
  try {
    const [basics, siengeBuildingId, stored] = await Promise.all([
      loadWorkBasics(workId),
      loadSiengeLink(workId).then(atrSiengeBuildingId, () => null),
      // Sem a migração 0074 (ou com falha na leitura), o painel casa só pelo nome.
      loadContractorLinks(workId).catch(() => ({ available: false, links: [] })),
    ]);
    if (!basics) return responseError('Obra não encontrada.', 404);
    const read = await readFvsNcs({ name: basics.name, code: basics.code, siengeBuildingId }, { fresh });
    const result: FvsNcsResponse = read.available ? { ...read, links: stored.links } : read;
    return NextResponse.json(result, { headers });
  } catch (cause) {
    logRouteError('GET /api/curto-prazo/ncs', cause, { actorId: profile.id, workId });
    return responseError('Não foi possível ler as NCs da FVS.', 502);
  }
}
