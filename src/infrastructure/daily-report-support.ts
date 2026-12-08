import { NextResponse } from 'next/server';
import { canAdminDailyReport, canWriteDailyReport } from '@/application/use-cases/daily-report-commands';
import { DAILY_READ_ONLY_MESSAGE, type DailySupport, type SiengeOption } from '@/domain/daily-report';
import type { User } from '@/domain/entities';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import { SIENGE_ACCOUNT_NAME, siengeEquipmentMode, type SiengeAccount, type SiengeLink } from '@/domain/sienge-account';
import { siengeAccountConfigured, siengeNotConfiguredMessage, SiengeError } from '@/infrastructure/integrations/sienge/client';
import {
  findSiengeUser,
  listDailyReportTypes,
  listDailyResources,
  listSiengeUsers,
  listSites,
} from '@/infrastructure/integrations/sienge/daily-report';
import {
  describeSiengeUser,
  isSiengeUserCodeFormat,
  matchSiengeUsers,
  type SiengeUser,
  type SiengeUserCheck,
} from '@/domain/sienge-daily-report';
import { logRouteError } from '@/infrastructure/log';
import {
  loadCompanyLinks,
  loadDailyLocals,
  loadSiengeLink,
  loadSiengeUserCode,
  loadWeekCommitments,
} from '@/infrastructure/repositories/supabase/daily-report-repository';

/** O que as rotas de `/api/diario` têm em comum (24/11/2026): o portão de acesso e a montagem do "apoio"
 * do diário (listas do Sienge, locais, ligações, sugestões). Só Route Handlers importam este arquivo. */

export const dailyHeaders = { 'Cache-Control': 'no-store' };
export const dailyError = (error: string, status: number, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ error, ...extra }, { status, headers: dailyHeaders });
export const DAILY_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Quem tem o módulo do diário liberado e um perfil. `write` recusa o papel consulta; `admin` só deixa o
 * administrador (excluir do Sienge e reabrir). A obra, cada rota confere com `profile.workIds`. */
export async function dailyGate(level: 'read' | 'write' | 'admin'): Promise<{ profile: User } | NextResponse> {
  const gate = await requireModuleAccess('diario');
  if (gate.error) return gate.error;
  const profile = gate.access.profile;
  if (!profile) return dailyError('Perfil não provisionado. Contate o gestor.', 403);
  if (level !== 'read' && !canWriteDailyReport(profile)) return dailyError(DAILY_READ_ONLY_MESSAGE, 403);
  if (level === 'admin' && !canAdminDailyReport(profile)) return dailyError('Só o administrador exclui o diário do Sienge e reabre.', 403);
  return { profile };
}

/** O corpo JSON como objeto, ou nulo se não for um. */
export async function dailyBody(request: Request): Promise<Record<string, unknown> | null> {
  const body: unknown = await request.json().catch(() => null);
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
}
export const dailyText = (value: unknown) => (typeof value === 'string' ? value : '');

type SiengeLists = Pick<DailySupport, 'siengeConfigured' | 'eventTypes' | 'crewTypes' | 'equipmentTypes' | 'sites' | 'supportError'> & {
  /** Usuários do Sienge, só para sugerir o "Sou eu" no servidor: a lista não vai para a tela. */
  users: SiengeUser[];
};

/** As listas do Sienge para a tela, do Sienge da conta da obra. Tudo aqui é opcional: sem as variáveis, sem
 * empreendimento ligado ou com o Sienge fora, as listas vêm vazias (`sites: null`) e `supportError` diz o porquê
 * em uma frase. Nunca lança. A lista de locais responder 403 (o caso até a liberação de 24/11/2026) não é erro:
 * `sites` vem nulo e a tela liga o local pelo código.
 *
 * Na Dreamis (modo `resource`, 05/12/2026) os tipos do diário são só os de ocorrência; a mão de obra e o
 * equipamento são insumos do orçamento da obra (`listDailyResources`), que exigem o empreendimento ligado. Desde
 * 08/12/2026 a mão de obra tem o modo da OBRA (`link.crewMode`: o Brizz, da ATR, vai por insumo) e o equipamento o
 * da conta: uma obra da ATR por função lê as duas coisas, os insumos do orçamento e os tipos. */
export async function loadSiengeLists(link: SiengeLink, context: Record<string, unknown> = {}): Promise<SiengeLists> {
  const { account, buildingId, crewMode } = link;
  const equipmentMode = siengeEquipmentMode(account);
  const needsResources = crewMode === 'resource' || equipmentMode === 'resource';
  const empty = { eventTypes: [] as SiengeOption[], crewTypes: [] as SiengeOption[], equipmentTypes: [] as SiengeOption[], sites: null };
  const noUsers: SiengeUser[] = [];
  if (!siengeAccountConfigured(account))
    return {
      ...empty,
      users: noUsers,
      siengeConfigured: false,
      supportError:
        account === 'atr'
          ? 'O Sienge não está configurado no servidor: as listas do Sienge não foram carregadas.'
          : `O Sienge da ${SIENGE_ACCOUNT_NAME[account]} não está configurado no servidor: as listas do Sienge não foram carregadas.`,
    };
  const reason = (error: unknown, what: string) => {
    if (error instanceof SiengeError) return `Não foi possível ler ${what} do Sienge: ${error.message}`;
    logRouteError('diario loadSiengeLists', error, context);
    return `Não foi possível ler ${what} do Sienge.`;
  };
  const [types, sites, users, resources] = await Promise.allSettled([
    listDailyReportTypes(account),
    buildingId === null ? Promise.resolve(null) : listSites(buildingId, account),
    listSiengeUsers(account),
    needsResources && buildingId !== null ? listDailyResources(buildingId, account) : Promise.resolve(null),
  ]);
  // A lista de usuários é só sugestão: se falhar, a pessoa digita o código e nada é avisado.
  if (users.status === 'rejected' && !(users.reason instanceof SiengeError)) logRouteError('diario listSiengeUsers', users.reason, context);
  const errors: string[] = [];
  const typeNames = ['os tipos de ocorrência', crewMode === 'type' ? 'equipe' : '', equipmentMode === 'type' ? 'equipamento' : '']
    .filter(Boolean)
    .join(', ')
    .replace(/, ([^,]+)$/, ' e $1');
  const resourceNames = [crewMode === 'resource' ? 'mão de obra' : '', equipmentMode === 'resource' ? 'equipamento' : '']
    .filter(Boolean)
    .join(' e ');
  if (types.status === 'rejected') errors.push(reason(types.reason, typeNames));
  if (resources.status === 'rejected') errors.push(reason(resources.reason, `os insumos de ${resourceNames} do orçamento`));
  if (sites.status === 'rejected') errors.push(reason(sites.reason, 'os locais'));
  if (buildingId === null) errors.push('A obra não está ligada a um empreendimento do Sienge (Configurações da obra).');
  const typeLists = types.status === 'fulfilled' ? types.value : empty;
  const resourceLists = resources.status === 'fulfilled' ? resources.value : null;
  return {
    eventTypes: typeLists.eventTypes,
    crewTypes: crewMode === 'resource' ? (resourceLists?.crewTypes ?? []) : typeLists.crewTypes,
    equipmentTypes: equipmentMode === 'resource' ? (resourceLists?.equipmentTypes ?? []) : typeLists.equipmentTypes,
    sites: sites.status === 'fulfilled' ? sites.value : null,
    users: users.status === 'fulfilled' ? users.value : noUsers,
    siengeConfigured: true,
    supportError: errors.join(' '),
  };
}

/** Procura o login do Sienge que a pessoa digitou e diz, em texto para a tela, se ele existe, está ativo e de
 * quem é. Formato inválido não chega ao Sienge. Sem as variáveis (503) ou com o Sienge fora (502), devolve a
 * resposta de erro pronta. `live` = "Verificar de novo". */
export async function checkSiengeUser(
  typed: string,
  context: Record<string, unknown>,
  { live = false, account = 'atr' }: { live?: boolean; account?: SiengeAccount } = {},
): Promise<SiengeUserCheck | NextResponse> {
  if (!isSiengeUserCodeFormat(typed)) return describeSiengeUser(typed, null);
  if (!siengeAccountConfigured(account)) return dailyError(siengeNotConfiguredMessage(account), 503);
  try {
    return describeSiengeUser(typed, await findSiengeUser(typed, { live, account }));
  } catch (error) {
    if (!(error instanceof SiengeError)) logRouteError('diario checkSiengeUser', error, context);
    return dailyError('Não foi possível conferir o usuário no Sienge agora. Tente de novo em instantes.', 502);
  }
}

/** O apoio inteiro do diário de uma obra num dia. As leituras do banco lançam (a rota trata); as do
 * Sienge, não. Desde 04/12/2026 sem as sugestões de empresa e função: a mão de obra é só leitura no diário. */
export async function loadDailySupport(
  workId: string,
  date: string,
  person: { id: string; name: string; email?: string | null },
): Promise<DailySupport> {
  const profileId = person.id;
  const link = await loadSiengeLink(workId);
  const [{ users, ...lists }, locals, companyLinks, commitments, siengeUserCode] = await Promise.all([
    loadSiengeLists(link, { actorId: profileId, workId }),
    loadDailyLocals(workId),
    loadCompanyLinks(link.account),
    loadWeekCommitments(workId, date),
    loadSiengeUserCode(profileId, link.account),
  ]);
  return {
    siengeAccount: link.account,
    dailyMode: link.crewMode,
    equipmentMode: siengeEquipmentMode(link.account),
    siengeBuildingId: link.buildingId,
    ...lists,
    locals,
    companyLinks,
    commitments,
    siengeUserCode,
    siengeUserMatches: siengeUserCode ? [] : matchSiengeUsers(person, users),
  };
}
