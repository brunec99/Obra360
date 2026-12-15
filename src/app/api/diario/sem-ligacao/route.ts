import { NextResponse, type NextRequest } from 'next/server';
import { canAdminDailyReport } from '@/application/use-cases/daily-report-commands';
import { dailyError, dailyGate, dailyHeaders } from '@/infrastructure/daily-report-support';
import { logRouteError } from '@/infrastructure/log';
import { countUnlinkedForWork } from '@/infrastructure/repositories/supabase/sienge-unlinked-repository';

export const runtime = 'nodejs';

/** O número do item 2.4 do menu (14/12/2026, regra 6 do modelo "empresa sem ligação"): quantas empresas da lista de
 * presença da obra (`?workId=`) estão sem ligação com o Sienge, como o agendador do servidor
 * (`sienge-unlinked-scheduler.ts`) deixou na tabela da migração 0077. Só o administrador vê (é ele quem liga). Não
 * chama o Sienge: é uma contagem no banco, barata para o menu pedir a cada troca de tela. `count` nulo = a tabela
 * ainda não existe ou não respondeu; o menu não mostra nada. */
export async function GET(request: NextRequest) {
  const gate = await dailyGate('read');
  if (gate instanceof NextResponse) return gate;
  const { profile } = gate;
  if (!canAdminDailyReport(profile)) return dailyError('Só o administrador vê as empresas sem ligação com o Sienge.', 403);
  const workId = request.nextUrl.searchParams.get('workId') ?? '';
  if (!workId) return dailyError('Informe a obra.', 400);
  if (!profile.workIds.includes(workId)) return dailyError('Você não tem acesso a esta obra.', 403);
  let count: number | null = null;
  try {
    count = await countUnlinkedForWork(workId);
  } catch (error) {
    // O número é só um lembrete: sem ele, o menu fica como sempre foi.
    logRouteError('GET /api/diario/sem-ligacao', error, { actorId: profile.id, workId });
  }
  return NextResponse.json({ count } satisfies { count: number | null }, { headers: dailyHeaders });
}
