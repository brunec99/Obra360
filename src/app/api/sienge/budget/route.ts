import { NextResponse, type NextRequest } from 'next/server';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { loadSiengeLink } from '@/infrastructure/repositories/supabase/daily-report-repository';
import { SiengeError, siengeAccountConfigured, siengeNotConfiguredMessage } from '@/infrastructure/integrations/sienge/client';
import { sharedBudgetCache } from '@/infrastructure/integrations/sienge/budget-shared';
import type { SiengeLink } from '@/domain/sienge-account';
import { logRouteError } from '@/infrastructure/log';

export const runtime = 'nodejs';
// Um orçamento grande (o do Atmos tem cerca de 11 mil linhas) são dezenas de páginas no Sienge.
export const maxDuration = 300;
const headers = { 'Cache-Control': 'no-store' };
const fail = (error: string, status: number, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ error, ...extra }, { status, headers });

/** A última leitura de cada empreendimento (de cada conta do Sienge, desde 05/12/2026) fica 15 minutos na memória do servidor e vale para todos:
 * reabrir o diálogo ou "Ler de novo" dentro da janela não repete as dezenas de chamadas pagas ao
 * Sienge, e dois pedidos ao mesmo tempo viram uma leitura só (24/11/2026). Desde 30/11/2026 a memória é a
 * do processo (`sharedBudgetCache`), dividida com a busca de apropriação da saída bipada do Estoque. */
const cache = sharedBudgetCache();

/** Orçamento do Sienge da obra (23/11/2026), para o "Buscar do Sienge" da visão Custos da Linha de
 * Balanço: lê o empreendimento ligado à obra nas Configurações e devolve os itens com valor de cada
 * unidade construtiva. Não grava nada: a tela põe os itens no rascunho e o "Salvar" de sempre grava
 * com `save_costs`. Traz valores em reais, por isso só entra quem edita o longo prazo da obra.
 *
 * Desde 05/12/2026 lê no Sienge da conta da obra (ATR ou Dreamis, `loadSiengeLink`): o empreendimento 1 do
 * Tauá é lido no Sienge da Dreamis, e a memória separa as duas contas. */
export async function GET(request: NextRequest) {
  const gate = await requireModuleAccess('longo-prazo');
  if (gate.error) return gate.error;
  const { profile } = gate.access;
  if (!profile) return fail('Perfil não provisionado. Contate o gestor.', 403);
  if (profile.role === 'viewer') return fail('Seu perfil permite apenas consulta.', 403);
  const workId = request.nextUrl.searchParams.get('workId') ?? '';
  if (!workId) return fail('Obra não informada.', 400);
  if (!profile.workIds.includes(workId)) return fail('Você não tem acesso a esta obra.', 403);

  // Sem a coluna da ligação (0057) a obra conta como não ligada; sem a da conta (0067), é da ATR.
  let link: SiengeLink;
  try {
    link = await loadSiengeLink(workId);
  } catch (cause) {
    logRouteError('GET /api/sienge/budget', cause, { actorId: profile.id, workId, step: 'settings' });
    return fail('Não foi possível ler as configurações da obra.', 502);
  }
  const { account, buildingId } = link;
  if (!siengeAccountConfigured(account)) return fail(siengeNotConfiguredMessage(account), 503, { reason: 'not-configured' });
  if (!buildingId)
    return fail(
      'Esta obra ainda não está ligada a um empreendimento do Sienge. O administrador faz a ligação em Configurações da obra.',
      409,
      {
        reason: 'not-linked',
      },
    );

  // `atualizar=1` (o "Ler de novo") segue aceito, mas só lê no Sienge depois do intervalo mínimo.
  try {
    // Os agrupadores (V1.40.1) servem só ao Controle de custos: a visão Custos recebe o mesmo de antes.
    const { groups: _groups, ...budget } = await cache.get(buildingId, account);
    return NextResponse.json(budget, { headers });
  } catch (cause) {
    if (cause instanceof SiengeError) return fail(cause.message, cause.status);
    logRouteError('GET /api/sienge/budget', cause, { actorId: profile.id, workId, buildingId, account });
    return fail('Não foi possível ler o orçamento no Sienge. Tente de novo em instantes.', 502);
  }
}
