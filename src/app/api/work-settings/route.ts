import { NextResponse, type NextRequest } from 'next/server';
import { getRouteProfile } from '@/infrastructure/auth/supabase-server';
import { getServiceClient } from '@/infrastructure/repositories/supabase/client';
import { normalizeWeekOne } from '@/domain/week-numbering';
import { validateDate } from '@/domain/validation';
import { parseSiengeBuildingId } from '@/domain/sienge-budget';
import {
  DEFAULT_SIENGE_ACCOUNT,
  isSiengeAccount,
  isSiengeDailyMode,
  toSiengeAccount,
  type SiengeAccount,
  type SiengeDailyMode,
} from '@/domain/sienge-account';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
const missingTable = (code?: string) => code === '42P01' || code === 'PGRST205';
/** 42703 = coluna inexistente no Postgres; PGRST204 = coluna fora do cache de esquema do PostgREST. */
const missingColumn = (code?: string) => code === '42703' || code === 'PGRST204';
const MIGRATION_0025 = 'Aplique a migração 0025_work_settings.sql no Supabase para salvar a semana 1.';
const MIGRATION_0029 = 'Aplique a migração 0029_work_location.sql no Supabase para salvar o local da obra.';
const MIGRATION_0057 = 'Aplique a migração 0057_sienge_link.sql no Supabase para ligar a obra ao Sienge.';
const MIGRATION_0067 = 'Aplique a migração 0067_sienge_accounts.sql no Supabase para ligar a obra ao Sienge da Dreamis.';
const MIGRATION_0070 =
  'Aplique a migração 0070_sienge_daily_mode.sql no Supabase para escolher como a mão de obra do Diário de Obra vai ao Sienge.';

type Row = {
  week_one_start?: string | null;
  place?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  sienge_building_id?: number | null;
  sienge_account?: string | null;
  sienge_daily_mode?: string | null;
};
type Location = { place: string; latitude: number; longitude: number };

const UNAVAILABLE = {
  available: false,
  weekOneStart: null,
  place: null,
  latitude: null,
  longitude: null,
  locationAvailable: false,
  siengeBuildingId: null,
  siengeAvailable: false,
  siengeAccount: DEFAULT_SIENGE_ACCOUNT,
  siengeAccountAvailable: false,
  siengeDailyMode: null,
  siengeDailyModeAvailable: false,
};
/** Quais colunas opcionais a base já tem: o local (0029), a ligação com o Sienge (0057), a conta do Sienge
 * (0067) e o modo da mão de obra do diário (0070). Cada uma faltando deixa só a sua parte indisponível. */
type Columns = { locationAvailable: boolean; siengeAvailable: boolean; accountAvailable: boolean; dailyModeAvailable: boolean };
const settingsOf = (row: Row | null, { locationAvailable, siengeAvailable, accountAvailable, dailyModeAvailable }: Columns) => ({
  available: true,
  weekOneStart: row?.week_one_start ?? null,
  place: locationAvailable ? (row?.place ?? null) : null,
  latitude: locationAvailable ? (row?.latitude ?? null) : null,
  longitude: locationAvailable ? (row?.longitude ?? null) : null,
  locationAvailable,
  siengeBuildingId: siengeAvailable ? (row?.sienge_building_id ?? null) : null,
  siengeAvailable,
  // Antes da 0067 toda obra é da ATR (05/12/2026).
  siengeAccount: accountAvailable ? toSiengeAccount(row?.sienge_account) : DEFAULT_SIENGE_ACCOUNT,
  siengeAccountAvailable: accountAvailable,
  // Modo da mão de obra do Diário de Obra (08/12/2026): nulo = o padrão da conta da obra.
  siengeDailyMode: dailyModeAvailable && isSiengeDailyMode(row?.sienge_daily_mode) ? row.sienge_daily_mode : null,
  siengeDailyModeAvailable: dailyModeAvailable,
});

/** Lê a linha da obra. Sem a coluna da 0070 relê sem ela e o modo da mão de obra fica o da conta; sem a da 0067
 * relê sem ela e a obra fica na conta ATR do Sienge; sem a da 0057 relê sem ela e marca o Sienge como
 * indisponível; sem as colunas da 0029 relê só a semana 1 e marca o local como indisponível. Assim a semana 1
 * continua funcionando numa base que ainda não recebeu as migrações novas. */
async function readRow(workId: string): Promise<{ row: Row | null; columns: Columns; error: { code?: string } | null }> {
  const table = () => getServiceClient().from('work_settings');
  const tiers: { select: string; columns: Columns }[] = [
    {
      select: 'week_one_start, place, latitude, longitude, sienge_building_id, sienge_account, sienge_daily_mode',
      columns: { locationAvailable: true, siengeAvailable: true, accountAvailable: true, dailyModeAvailable: true },
    },
    {
      select: 'week_one_start, place, latitude, longitude, sienge_building_id, sienge_account',
      columns: { locationAvailable: true, siengeAvailable: true, accountAvailable: true, dailyModeAvailable: false },
    },
    {
      select: 'week_one_start, place, latitude, longitude, sienge_building_id',
      columns: { locationAvailable: true, siengeAvailable: true, accountAvailable: false, dailyModeAvailable: false },
    },
    {
      select: 'week_one_start, place, latitude, longitude',
      columns: { locationAvailable: true, siengeAvailable: false, accountAvailable: false, dailyModeAvailable: false },
    },
    {
      select: 'week_one_start',
      columns: { locationAvailable: false, siengeAvailable: false, accountAvailable: false, dailyModeAvailable: false },
    },
  ];
  const read = async ({ select, columns }: (typeof tiers)[number]) => {
    const { data, error } = await table().select(select).eq('work_id', workId).maybeSingle();
    return { row: error ? null : ((data as Row | null) ?? null), columns, error };
  };
  // Coluna faltando desce um degrau; qualquer outro erro (ou o último degrau) volta como está.
  for (const tier of tiers.slice(0, -1)) {
    const result = await read(tier);
    if (!result.error || !missingColumn(result.error.code)) return result;
  }
  return read(tiers[tiers.length - 1]);
}

/** Valida o local vindo do cliente: nome de 1 a 120 caracteres e coordenadas dentro do globo. Devolve
 * a mensagem em vez de lançar, para a resposta 400 sair numa linha. */
function parseLocation(input: unknown): Location | string {
  if (!input || typeof input !== 'object') return 'Local da obra inválido.';
  const { place, latitude, longitude } = input as Record<string, unknown>;
  const name = typeof place === 'string' ? place.trim() : '';
  if (!name || name.length > 120) return 'Informe o local da obra com até 120 caracteres.';
  if (typeof latitude !== 'number' || !Number.isFinite(latitude) || Math.abs(latitude) > 90) return 'Latitude inválida (de -90 a 90).';
  if (typeof longitude !== 'number' || !Number.isFinite(longitude) || Math.abs(longitude) > 180)
    return 'Longitude inválida (de -180 a 180).';
  return { place: name, latitude, longitude };
}

/** Sem a migração 0025 a leitura responde "indisponível" em vez de erro: a planilha segue com a
 * numeração automática, e só a gravação pede a migração. Sem a 0029, só o local fica indisponível. */
export async function GET(request: NextRequest) {
  const workId = request.nextUrl.searchParams.get('workId') ?? '';
  if (!workId) return responseError('Obra não informada.', 400);
  try {
    const profile = await getRouteProfile();
    if (!profile?.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);
    const { row, columns, error } = await readRow(workId);
    if (error)
      return missingTable(error.code)
        ? NextResponse.json(UNAVAILABLE, { headers })
        : responseError('Não foi possível ler as configurações da obra.', 502);
    return NextResponse.json(settingsOf(row, columns), { headers });
  } catch {
    return responseError('Falha ao ler as configurações da obra.', 502);
  }
}

/** Atualização parcial: só as chaves presentes no corpo mudam (`weekOneStart`, `location` e/ou
 * `siengeBuildingId`); o resto vem da linha atual. `location: null` limpa as três colunas e
 * `siengeBuildingId: null` desfaz a ligação com o Sienge, que só o administrador grava.
 *
 * Conta do Sienge (05/12/2026): `siengeAccount` ('atr' ou 'dreamis') só vai junto com um `siengeBuildingId`,
 * porque o código do empreendimento só vale dentro da sua conta: trocar de conta é escolher um empreendimento
 * da conta nova. Um `siengeBuildingId` sem `siengeAccount` é da ATR (a tela de antes só listava a ATR), e
 * desfazer a ligação volta a obra para a ATR.
 *
 * Modo da mão de obra do Diário de Obra (08/12/2026): `siengeDailyMode` ('type', 'resource' ou nulo = padrão da
 * conta), só o administrador, só com a migração 0070. Independe do empreendimento: vale para o diário da obra. */
export async function PUT(request: NextRequest) {
  let body: {
    workId?: unknown;
    weekOneStart?: unknown;
    location?: unknown;
    siengeBuildingId?: unknown;
    siengeAccount?: unknown;
    siengeDailyMode?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return responseError('Corpo da requisição inválido.', 400);
  }
  if (!body || typeof body !== 'object') return responseError('Corpo da requisição inválido.', 400);
  const workId = typeof body.workId === 'string' ? body.workId : '';
  if (!workId) return responseError('Obra não informada.', 400);
  const hasWeekOne = 'weekOneStart' in body;
  const hasLocation = 'location' in body;
  const hasSienge = 'siengeBuildingId' in body;
  const hasAccount = 'siengeAccount' in body;
  const hasDailyMode = 'siengeDailyMode' in body;
  if (!hasWeekOne && !hasLocation && !hasSienge && !hasAccount && !hasDailyMode) return responseError('Nada para salvar.', 400);
  let weekOneStart: string | null = null;
  if (hasWeekOne && body.weekOneStart !== null) {
    if (typeof body.weekOneStart !== 'string') return responseError('Data da semana 1 inválida.', 400);
    try {
      validateDate(body.weekOneStart);
      weekOneStart = normalizeWeekOne(body.weekOneStart);
    } catch {
      return responseError('Data da semana 1 inválida.', 400);
    }
  }
  let location: Location | null = null;
  if (hasLocation && body.location !== null) {
    const parsed = parseLocation(body.location);
    if (typeof parsed === 'string') return responseError(parsed, 400);
    location = parsed;
  }
  let siengeBuildingId: number | null = null;
  if (hasSienge && body.siengeBuildingId !== null) {
    siengeBuildingId = parseSiengeBuildingId(body.siengeBuildingId);
    if (siengeBuildingId === null) return responseError('Código do empreendimento do Sienge inválido.', 400);
  }
  let siengeAccount: SiengeAccount = DEFAULT_SIENGE_ACCOUNT;
  if (hasAccount) {
    if (!isSiengeAccount(body.siengeAccount)) return responseError('Conta do Sienge inválida.', 400);
    if (siengeBuildingId === null) return responseError('Para trocar a conta do Sienge, escolha o empreendimento da conta nova.', 400);
    siengeAccount = body.siengeAccount;
  }
  let siengeDailyMode: SiengeDailyMode | null = null;
  if (hasDailyMode && body.siengeDailyMode !== null) {
    if (!isSiengeDailyMode(body.siengeDailyMode)) return responseError('Modo da mão de obra do diário inválido.', 400);
    siengeDailyMode = body.siengeDailyMode;
  }
  try {
    const profile = await getRouteProfile();
    if (!profile?.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);
    if (profile.role === 'viewer') return responseError('Seu perfil permite apenas consulta.', 403);
    const current = await readRow(workId);
    if (current.error)
      return responseError(missingTable(current.error.code) ? MIGRATION_0025 : 'Não foi possível ler as configurações da obra.', 502);
    const { locationAvailable, siengeAvailable, accountAvailable, dailyModeAvailable } = current.columns;
    if (hasLocation && !locationAvailable) return responseError(MIGRATION_0029, 502);
    if (hasSienge && profile.role !== 'admin') return responseError('Só o administrador liga a obra ao Sienge.', 403);
    if (hasSienge && !siengeAvailable) return responseError(MIGRATION_0057, 502);
    if (hasDailyMode && profile.role !== 'admin')
      return responseError('Só o administrador escolhe como a mão de obra do diário vai ao Sienge.', 403);
    if (hasDailyMode && !dailyModeAvailable) return responseError(MIGRATION_0070, 502);
    // Antes da 0067 só existe a ATR: a Dreamis pede a migração, a ATR grava como sempre.
    if (siengeAccount !== DEFAULT_SIENGE_ACCOUNT && !accountAvailable) return responseError(MIGRATION_0067, 502);
    const row = current.row;
    const merged: Row & { work_id: string; updated_at: string; updated_by: string } = {
      work_id: workId,
      week_one_start: hasWeekOne ? weekOneStart : (row?.week_one_start ?? null),
      updated_at: new Date().toISOString(),
      updated_by: profile.id,
    };
    // Só manda as colunas da 0029 quando elas existem; senão o PostgREST recusa a linha inteira.
    if (locationAvailable) {
      merged.place = hasLocation ? (location?.place ?? null) : (row?.place ?? null);
      merged.latitude = hasLocation ? (location?.latitude ?? null) : (row?.latitude ?? null);
      merged.longitude = hasLocation ? (location?.longitude ?? null) : (row?.longitude ?? null);
    }
    if (siengeAvailable) merged.sienge_building_id = hasSienge ? siengeBuildingId : (row?.sienge_building_id ?? null);
    // A conta anda com o empreendimento; sem ligação, a obra volta para a ATR.
    if (accountAvailable)
      merged.sienge_account = hasSienge
        ? siengeBuildingId === null
          ? DEFAULT_SIENGE_ACCOUNT
          : siengeAccount
        : toSiengeAccount(row?.sienge_account);
    if (dailyModeAvailable)
      merged.sienge_daily_mode = hasDailyMode ? siengeDailyMode : isSiengeDailyMode(row?.sienge_daily_mode) ? row.sienge_daily_mode : null;
    const { error } = await getServiceClient().from('work_settings').upsert(merged);
    if (error)
      return responseError(
        missingTable(error.code)
          ? MIGRATION_0025
          : missingColumn(error.code)
            ? hasDailyMode
              ? MIGRATION_0070
              : hasSienge
                ? siengeAccount === DEFAULT_SIENGE_ACCOUNT
                  ? MIGRATION_0057
                  : MIGRATION_0067
                : MIGRATION_0029
            : 'Não foi possível salvar as configurações da obra.',
        502,
      );
    return NextResponse.json(settingsOf(merged, current.columns), { headers });
  } catch {
    return responseError('Falha ao salvar as configurações da obra.', 502);
  }
}
