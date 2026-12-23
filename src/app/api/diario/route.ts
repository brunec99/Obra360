import { NextResponse, type NextRequest } from 'next/server';
import { canAdminDailyReport, canWriteDailyReport, crewsOfDay } from '@/application/use-cases/daily-report-commands';
import { EMPTY_DAILY_PREVIOUS, type DailyReportResponse } from '@/domain/daily-report';
import { UNLINKED_LOOKBACK_DAYS, unlinkedCompanies } from '@/domain/sienge-crew-match';
import { validateDate } from '@/domain/validation';
import { getAuthUser } from '@/infrastructure/auth/supabase-server';
import { todayInSaoPaulo } from '@/infrastructure/clock';
import { dailyError, dailyGate, dailyHeaders, loadDailySupport } from '@/infrastructure/daily-report-support';
import { logRouteError } from '@/infrastructure/log';
import { SupabasePlanningRepository } from '@/infrastructure/repositories/supabase/planning-repository';
import {
  DailyReportUnavailableError,
  loadDailyDays,
  loadDailyPrevious,
  loadDailyReport,
  loadDailySentCrews,
  loadPresenceSummary,
  signDailyPhotos,
} from '@/infrastructure/repositories/supabase/daily-report-repository';
import { HeadcountUnavailableError, loadHeadcountRange } from '@/infrastructure/repositories/supabase/headcount-repository';
import { dailyResponsibleBlock } from '@/domain/daily-reminder';
import {
  DailyResponsiblesUnavailableError,
  loadDailyResponsibles,
  loadPeopleByIds,
} from '@/infrastructure/repositories/supabase/daily-responsible-repository';
import type { DiaryResponsibles } from '@/modules/configuracoes/daily-responsibles-view';

export const runtime = 'nodejs';
export const maxDuration = 60;

/** O dia `days` dias antes (AAAA-MM-DD), em UTC, sem fuso: só conta dias. */
const daysBefore = (date: string, days: number) => {
  const at = new Date(`${date}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() - days);
  return at.toISOString().slice(0, 10);
};

/** Quem recebe o lembrete do diário desta obra (20/12/2026, regra 10 do modelo dos responsáveis): o alto da aba 3.4
 * mostra os nomes, ou avisa que ninguém recebe. Só quem pode receber (`dailyResponsibleBlock` nulo: tem a obra, o
 * Diário de Obra e não é Consulta), em ordem de nome. Nunca lança: sem a migração 0082, ou com falha na leitura, volta
 * `available: false` e o diário abre igual. A ligação com o Sienge entra depois, pelo apoio (`siengeLinked`). */
async function loadResponsibleNames(workId: string, actorId: string): Promise<Omit<DiaryResponsibles, 'siengeLinked'>> {
  try {
    const marks = await loadDailyResponsibles(workId);
    const people = await loadPeopleByIds(marks.map(mark => mark.profileId));
    const names = people
      .filter(person => dailyResponsibleBlock(person, workId) === null)
      .map(person => person.name.trim() || 'Sem nome')
      .sort((a, b) => a.localeCompare(b, 'pt-BR'));
    return { available: true, names };
  } catch (error) {
    if (!(error instanceof DailyResponsiblesUnavailableError)) logRouteError('GET /api/diario (responsáveis)', error, { actorId, workId });
    return { available: false, names: [] };
  }
}

/** O diário de uma obra num dia (`?workId=&date=`, a data padrão é hoje em São Paulo): o diário e as fotos
 * (nulo e vazio se o dia ainda não tem), a mão de obra do dia lida do histograma (só leitura desde 04/12/2026: quem
 * preenche é a lista de presença do Histograma), os diários dos 60 dias até a data, o que o dia aproveita dos
 * diários anteriores (equipamentos e jornada, 14/12/2026) e o apoio (listas do Sienge, locais, ligações,
 * sugestões). Lê quem tem o módulo e a obra;
 * `canEdit` e `canAdmin` só escondem botões — quem barra são as rotas de gravação. O Sienge nunca derruba
 * esta rota: sem ele as listas vêm vazias e `support.supportError` explica. Sem a migração 0059 (ou sem o
 * histograma, 0045) responde "indisponível". Desde 20/12/2026 traz também `responsibles`, quem recebe o lembrete do
 * diário (opcional: o modo de campo e o aparelho ignoram). */
export async function GET(request: NextRequest) {
  const gate = await dailyGate('read');
  if (gate instanceof NextResponse) return gate;
  const { profile } = gate;
  const workId = request.nextUrl.searchParams.get('workId') ?? '';
  // Sem obra: as obras da pessoa, para o modo de campo (`/campo/diario`) montar a lista e abrir sem sinal
  // depois. Mesmo recorte leve do snapshot que a terminalidade usa no campo.
  if (!workId) {
    try {
      const snapshot = await new SupabasePlanningRepository().getSnapshot({ workIds: profile.workIds, commitments: { ids: [] } });
      const works = snapshot.works
        .filter(work => profile.workIds.includes(work.id) && work.active !== false)
        .map(work => ({ id: work.id, name: work.name, code: work.code }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
      return NextResponse.json({ works }, { headers: dailyHeaders });
    } catch (error) {
      logRouteError('GET /api/diario', error, { actorId: profile.id });
      return dailyError('Não foi possível carregar as obras.', 502);
    }
  }
  if (!profile.workIds.includes(workId)) return dailyError('Você não tem acesso a esta obra.', 403);
  const today = todayInSaoPaulo();
  const date = request.nextUrl.searchParams.get('date') || today;
  try {
    validateDate(date);
  } catch {
    return dailyError('Data inválida.', 400);
  }
  try {
    // O apoio (listas do Sienge, locais, ligações) não depende de nada da primeira leva: começa junto com ela
    // (22/12/2026), em vez de só depois, e as idas ao Sienge deixam de somar ao tempo das leituras do banco. Ele
    // continua sendo aguardado na segunda leva, então a falha dele é tratada onde sempre foi; o `catch` vazio só
    // evita rejeição sem tratamento quando a primeira leva falha antes.
    const supportRead = getAuthUser()
      .catch(() => null)
      .then(authUser => loadDailySupport(workId, date, { id: profile.id, name: profile.name, email: authUser?.email }));
    supportRead.catch(() => undefined);
    const [current, headcount, days, previous, presence, responsibles] = await Promise.all([
      loadDailyReport(workId, date),
      // A mão de obra do diário é a do histograma naquele dia (sem sugestões desde 04/12/2026). Os 30 dias antes servem
      // só ao aviso de empresa sem ligação com o Sienge (14/12/2026).
      loadHeadcountRange(workId, daysBefore(date, UNLINKED_LOOKBACK_DAYS - 1), date),
      loadDailyDays(workId, date),
      // Só ajuda a preencher ("Copiar anterior" e a jornada sugerida): falha aqui não derruba o diário.
      loadDailyPrevious(workId, date).catch(error => {
        logRouteError('GET /api/diario (anteriores)', error, { actorId: profile.id, workId, date });
        return EMPTY_DAILY_PREVIOUS;
      }),
      loadPresenceSummary(workId, date),
      loadResponsibleNames(workId, profile.id),
    ]);
    const [photos, support, sentCrews] = await Promise.all([
      signDailyPhotos(current.photos),
      supportRead,
      current.report?.status === 'sent' ? loadDailySentCrews(current.report.id) : Promise.resolve(null),
    ]);
    const dayEntries = headcount.entries.filter(entry => entry.workedOn === date);
    const crewsChangedAt = dayEntries.reduce<string | null>((last, entry) => {
      const at = entry.updatedAt > entry.createdAt ? entry.updatedAt : entry.createdAt;
      return last === null || at > last ? at : last;
    }, null);
    const body: Extract<DailyReportResponse, { available: true }> & { responsibles: DiaryResponsibles } = {
      available: true,
      canEdit: canWriteDailyReport(profile),
      canAdmin: canAdminDailyReport(profile),
      today,
      date,
      report: current.report,
      photos,
      crews: crewsOfDay(headcount.entries, date),
      days,
      support,
      previous,
      presence,
      // Só com a obra ligada a um empreendimento: obra que não envia ao Sienge não tem o que ligar.
      unlinked:
        support.siengeBuildingId === null
          ? []
          : unlinkedCompanies(headcount.entries, support.companyLinks, support.crewTypes, support.dailyMode),
      sentCrews,
      crewsChangedAt,
      responsibles: { ...responsibles, siengeLinked: support.siengeBuildingId !== null },
    };
    return NextResponse.json(body, { headers: dailyHeaders });
  } catch (error) {
    if (error instanceof DailyReportUnavailableError || error instanceof HeadcountUnavailableError)
      return NextResponse.json({ available: false } satisfies DailyReportResponse, { headers: dailyHeaders });
    logRouteError('GET /api/diario', error, { actorId: profile.id, workId, date });
    return dailyError('Não foi possível carregar o diário da obra.', 502);
  }
}
