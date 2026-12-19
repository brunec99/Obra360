import { brasiliaClock } from '../domain/weekly-summary';
import { logRouteError } from './log';

/** Leitura semanal do Controle de custos (aba 2.1, 19/12/2026, regra 6 de `cost-control-types.ts`). Um temporizador
 * dentro do próprio servidor do Obra 360 (como o do resumo semanal, iniciado por `src/instrumentation.ts`): a cada 5
 * minutos confere o relógio de Brasília e, na SEGUNDA-FEIRA a partir das 07:00, para cada obra que já tem foto do
 * controle de custos (a primeira leitura é sempre de alguém, pelo "Atualizar do Sienge") e está ligada a um
 * empreendimento do Sienge com a conta configurada neste servidor, uma de cada vez:
 * 1. lê o Sienge e grava a foto da semana (`refreshCostControl`, origem `semanal`). Se alguém leu há menos de uma hora,
 *    vale essa leitura; se a foto semanal do dia já existe (servidor reiniciado), não lê de novo;
 * 2. põe na fila de e-mail do Obra 360 (`outbound_emails`, entregue pelo n8n da ATR, `docs/email.md`) um e-mail por
 *    pessoa (administrador ou quem tem o módulo "custos", com a obra), montado por `domain/cost-control-email.ts`.
 *    A chave leva a segunda-feira, a obra e a pessoa: a fila não grava o mesmo e-mail duas vezes.
 * Obra que falha tenta de novo 30 minutos depois, no máximo 3 vezes na segunda-feira (cada leitura gasta a cota
 * diária pequena do bulk-data). Nada aqui derruba o servidor; nenhum nome de pessoa nem endereço vai a log. */

const LABEL = 'controle-custos';
export const COST_TICK_MS = 5 * 60_000;
const FIRST_TICK_MS = 4 * 60_000;
export const COST_WEEKLY_HOUR = 7;
export const COST_RETRY_MS = 30 * 60_000;
export const COST_MAX_ATTEMPTS = 3;
const BUILD_KEY = 'apenas-para-o-build';
type Env = Record<string, string | undefined>;
/** Ver `weekly-summary-scheduler.ts`: no servidor da ATR a URL só existe como foi gravada no build. */
const BUILT_SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;

/** Por que o agendador não roda neste processo; `null` = roda. Puro. */
export function costSchedulerBlocker(env: Env, supabaseUrl: string | undefined = BUILT_SUPABASE_URL): string | null {
  if (env.NODE_ENV !== 'production') return 'fora de produção';
  if (env.NEXT_RUNTIME && env.NEXT_RUNTIME !== 'nodejs') return 'runtime sem Node';
  if (env.NEXT_PHASE === 'phase-production-build') return 'durante o build';
  if (env.COST_CONTROL_DISABLED === '1' || env.COST_CONTROL_DISABLED === 'true') return 'COST_CONTROL_DISABLED ligada';
  if (!(supabaseUrl || env.NEXT_PUBLIC_SUPABASE_URL)) return 'sem NEXT_PUBLIC_SUPABASE_URL';
  if (!env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY === BUILD_KEY) return 'sem SUPABASE_SERVICE_ROLE_KEY';
  return null;
}

/** A segunda-feira (dia de Brasília) quando é hora da leitura semanal: segunda das 07:00 às 23:59. Fora disso, `null`. */
export function costWeeklyDue(now: Date): string | null {
  const { day, weekday, hour } = brasiliaClock(now);
  return weekday === 1 && hour >= COST_WEEKLY_HOUR ? day : null;
}

export interface CostTickState {
  /** Segunda-feira de `done`, `attempts` e `retryAt`. */
  day?: string;
  /** Obras já resolvidas nesta segunda (lidas e avisadas, ou que não entram). */
  done?: Set<string>;
  attempts?: Map<string, number>;
  retryAt?: Map<string, number>;
  running?: boolean;
  notedMissing?: boolean;
  notedNoSienge?: boolean;
}

/** Um ciclo: fora da janela não faz nada; um de cada vez; virou a segunda, esquece as obras da anterior. `run` vem de
 * fora para o teste. */
export async function costTick(
  now: Date,
  state: CostTickState,
  run: (day: string) => Promise<unknown>,
): Promise<'not-due' | 'skipped' | 'done'> {
  const day = costWeeklyDue(now);
  if (!day) return 'not-due';
  if (state.running) return 'skipped';
  if (state.day !== day) {
    state.day = day;
    state.done = new Set();
    state.attempts = new Map();
    state.retryAt = new Map();
  }
  state.running = true;
  try {
    await run(day);
    return 'done';
  } finally {
    state.running = false;
  }
}

type Note = (message: string, context?: Record<string, unknown>) => void;

/** A leitura e os e-mails da segunda-feira. Lança só o que impede o ciclo inteiro (ler as obras e as pessoas); cada
 * obra que falha vira uma linha de log e o resto segue. */
async function weeklyRun(state: CostTickState, day: string, note: Note): Promise<void> {
  const [
    { getServiceClient },
    repo,
    { loadSiengeLink },
    { siengeAccountConfigured },
    { SIENGE_ACCOUNTS },
    email,
    { enqueueOutboundEmail },
    { emailSiteOrigin },
  ] = await Promise.all([
    import('./repositories/supabase/client'),
    import('./repositories/supabase/cost-control-repository'),
    import('./repositories/supabase/daily-report-repository'),
    import('./integrations/sienge/client'),
    import('../domain/sienge-account'),
    import('../domain/cost-control-email'),
    import('./email/outbound-email'),
    import('./public-origin'),
  ]);
  // Servidor sem nenhuma conta do Sienge (a homologação usa o mesmo banco): não lê nem manda e-mail daqui.
  if (!SIENGE_ACCOUNTS.some(siengeAccountConfigured)) {
    if (!state.notedNoSienge) note('Leitura semanal do controle de custos parada: nenhuma conta do Sienge configurada neste servidor.');
    state.notedNoSienge = true;
    return;
  }
  const done = state.done ?? (state.done = new Set());
  const attempts = state.attempts ?? (state.attempts = new Map());
  const retryAt = state.retryAt ?? (state.retryAt = new Map());

  let workIds: string[];
  try {
    workIds = await repo.listCostSnapshotWorks();
    state.notedMissing = false;
  } catch (cause) {
    if (cause instanceof repo.CostControlUnavailableError) {
      if (!state.notedMissing) note('Leitura semanal do controle de custos parada: a tabela da migração 0081 não respondeu.');
      state.notedMissing = true;
      return;
    }
    throw cause;
  }
  const pending = workIds.filter(
    id => !done.has(id) && (attempts.get(id) ?? 0) < COST_MAX_ATTEMPTS && Date.now() >= (retryAt.get(id) ?? 0),
  );
  if (!pending.length) return;

  const client = getServiceClient();
  const works = await client.from('works').select('id, name, active').in('id', pending);
  if (works.error) throw new Error(`Falha ao ler as obras (${works.error.code ?? 'sem código'}).`);
  const workById = new Map(((works.data ?? []) as { id: string; name: string | null; active: boolean | null }[]).map(w => [w.id, w]));
  const profiles = await loadCostProfiles(client);
  const origin = emailSiteOrigin();

  let read = 0;
  let queued = 0;
  let failed = 0;
  for (const workId of pending) {
    const work = workById.get(workId);
    if (!work || work.active === false) {
      done.add(workId);
      continue;
    }
    try {
      const link = await loadSiengeLink(workId);
      if (link.buildingId === null || !siengeAccountConfigured(link.account)) {
        done.add(workId);
        continue;
      }
      let view: Awaited<ReturnType<typeof repo.loadCostControl>>;
      if (await repo.hasCostSnapshot(workId, day, 'semanal')) view = await repo.loadCostControl(workId, day);
      else {
        attempts.set(workId, (attempts.get(workId) ?? 0) + 1);
        try {
          view = await repo.refreshCostControl(workId, null, 'semanal');
          read++;
        } catch (cause) {
          // Alguém leu há menos de uma hora: a foto do dia já é essa leitura.
          if (!(cause instanceof repo.CostRefreshTooSoonError)) throw cause;
          view = await repo.loadCostControl(workId, day);
        }
      }
      if (view.report.hasReading) {
        for (const person of email.costEmailRecipients(profiles, workId)) {
          const message = email.costControlEmail({
            workId,
            workName: work.name ?? '',
            report: view.report,
            takenOn: day,
            siteOrigin: origin,
            firstName: person.name.trim().split(/\s+/)[0] || undefined,
          });
          try {
            const { created } = await enqueueOutboundEmail(
              {
                kind: email.COST_CONTROL_EMAIL_KIND,
                toUserId: person.id,
                subject: message.subject,
                html: message.html,
                text: message.text,
                idempotencyKey: email.costControlEmailKey(day, workId, person.id),
              },
              client,
            );
            if (created) queued++;
          } catch (cause) {
            logRouteError(LABEL, cause, { part: 'email', workId, toUserId: person.id });
          }
        }
      }
      done.add(workId);
    } catch (cause) {
      failed++;
      retryAt.set(workId, Date.now() + COST_RETRY_MS);
      logRouteError(LABEL, cause, { part: 'obra', workId, attempt: attempts.get(workId) ?? 0 });
    }
  }
  if (read || queued || failed)
    note('Leitura semanal do controle de custos.', { day, works: pending.length, read, emails: queued, failed });
}

/** Perfis que podem receber: os administradores e quem tem o módulo "custos" (o recorte por obra é do e-mail). */
async function loadCostProfiles(client: import('@supabase/supabase-js').SupabaseClient) {
  const columns = 'id, name, role, work_ids, module_access';
  const [admins, granted] = await Promise.all([
    client.from('profiles').select(columns).eq('role', 'admin'),
    client.from('profiles').select(columns).contains('module_access', ['custos']),
  ]);
  const error = admins.error ?? granted.error;
  if (error) throw new Error(`Falha ao ler quem recebe o controle de custos (${error.code ?? 'sem código'}).`);
  type ProfileRow = { id: string; name: string | null; role: string; work_ids: string[] | null; module_access: string[] | null };
  const byId = new Map<string, { id: string; name: string; role: string; workIds: string[]; modules: string[] }>();
  for (const row of [...(admins.data ?? []), ...(granted.data ?? [])] as ProfileRow[])
    byId.set(row.id, {
      id: row.id,
      name: row.name ?? '',
      role: row.role,
      workIds: Array.isArray(row.work_ids) ? row.work_ids : [],
      modules: Array.isArray(row.module_access) ? row.module_access : [],
    });
  return [...byId.values()];
}

const STARTED = Symbol.for('obra360.costControlScheduler');

/** Inicia o temporizador uma vez por processo. As leituras são importadas só na hora do ciclo, para o servidor subir
 * sem carregar o Sienge nem a Linha de Balanço. O log diz ao subir se o agendador ligou ou por que não ligou. */
export function startCostControlScheduler(env: Env = process.env, supabaseUrl: string | undefined = BUILT_SUPABASE_URL): boolean {
  const blocker = costSchedulerBlocker(env, supabaseUrl);
  const note: Note = (message, context = {}) =>
    console.log(JSON.stringify({ level: 'info', route: LABEL, at: new Date().toISOString(), message, ...context }));
  if (blocker) {
    if (env.NODE_ENV === 'production' && env.NEXT_PHASE !== 'phase-production-build')
      note(`Leitura semanal do controle de custos desligada: ${blocker}.`);
    return false;
  }
  const holder = globalThis as unknown as Record<symbol, boolean | undefined>;
  if (holder[STARTED]) return false;
  holder[STARTED] = true;
  note('Leitura semanal do controle de custos ligada: segunda-feira, a partir das 07:00 de Brasília.');
  const state: CostTickState = {};
  const tick = () => {
    costTick(new Date(), state, day => weeklyRun(state, day, note)).catch(cause => logRouteError(LABEL, cause, { part: 'tick' }));
  };
  setTimeout(tick, FIRST_TICK_MS).unref?.();
  setInterval(tick, COST_TICK_MS).unref?.();
  return true;
}
