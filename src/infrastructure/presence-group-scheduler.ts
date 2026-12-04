import { logRouteError } from './log';

/** Conferência das listas de presença vistas nos grupos das obras (03/12/2026, regra 13). A VM do agente de WhatsApp
 * lê os grupos e entrega cada lista à função `presence_report_group_post` (migração 0066), que só grava o texto. Este
 * temporizador, dentro do próprio servidor do Obra 360 (como o do resumo semanal, iniciado por `src/instrumentation.ts`),
 * pega as listas ainda não conferidas a cada 2 minutos, compara com a cópia do Obra 360 ou com o portal de
 * documentação e põe na fila o e-mail de quem aparece liberado sem estar. Nada aqui derruba o servidor. */

const LABEL = 'lista-presenca-grupo';
export const PRESENCE_TICK_MS = 2 * 60_000;
const FIRST_TICK_MS = 45_000;
const BATCH = 10;
const BUILD_KEY = 'apenas-para-o-build';
type Env = Record<string, string | undefined>;
/** Ver `weekly-summary-scheduler.ts`: no servidor da ATR a URL só existe como foi gravada no build. */
const BUILT_SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;

export function presenceSchedulerBlocker(env: Env, supabaseUrl: string | undefined = BUILT_SUPABASE_URL): string | null {
  if (env.NODE_ENV !== 'production') return 'fora de produção';
  if (env.NEXT_RUNTIME && env.NEXT_RUNTIME !== 'nodejs') return 'runtime sem Node';
  if (env.NEXT_PHASE === 'phase-production-build') return 'durante o build';
  if (env.PRESENCE_GROUP_DISABLED === '1' || env.PRESENCE_GROUP_DISABLED === 'true') return 'PRESENCE_GROUP_DISABLED ligada';
  if (!(supabaseUrl || env.NEXT_PUBLIC_SUPABASE_URL)) return 'sem NEXT_PUBLIC_SUPABASE_URL';
  if (!env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY === BUILD_KEY) return 'sem SUPABASE_SERVICE_ROLE_KEY';
  return null;
}

export interface PresenceTickState {
  running?: boolean;
  /** A migração 0066 não está no banco: registrado uma vez, sem repetir a cada ciclo. */
  notedMissing?: boolean;
}

/** Um ciclo: até `BATCH` listas. `work` vem de fora para o teste. */
export async function presenceTick(state: PresenceTickState, work: () => Promise<number>): Promise<'skipped' | 'done'> {
  if (state.running) return 'skipped';
  state.running = true;
  try {
    await work();
    return 'done';
  } finally {
    state.running = false;
  }
}

const STARTED = Symbol.for('obra360.presenceGroupScheduler');

export function startPresenceGroupScheduler(env: Env = process.env, supabaseUrl: string | undefined = BUILT_SUPABASE_URL): boolean {
  const blocker = presenceSchedulerBlocker(env, supabaseUrl);
  const note = (message: string) => console.log(JSON.stringify({ level: 'info', route: LABEL, at: new Date().toISOString(), message }));
  if (blocker) {
    if (env.NODE_ENV === 'production' && env.NEXT_PHASE !== 'phase-production-build')
      note(`Conferência das listas do grupo desligada: ${blocker}.`);
    return false;
  }
  const holder = globalThis as unknown as Record<symbol, boolean | undefined>;
  if (holder[STARTED]) return false;
  holder[STARTED] = true;
  note('Conferência das listas de presença do grupo ligada: a cada 2 minutos.');
  const state: PresenceTickState = {};
  const tick = () => {
    presenceTick(state, async () => {
      const { claimPendingPosts, PresenceUnavailableError } = await import('./repositories/supabase/presence-repository');
      const { checkGroupPost } = await import('./presence-service');
      const { emailSiteOrigin } = await import('./public-origin');
      let posts;
      try {
        posts = await claimPendingPosts(BATCH, new Date().toISOString());
      } catch (cause) {
        if (cause instanceof PresenceUnavailableError) {
          if (!state.notedMissing) note('Conferência das listas do grupo parada: migração 0066 não aplicada.');
          state.notedMissing = true;
          return 0;
        }
        throw cause;
      }
      let emailed = 0;
      for (const post of posts) emailed += await checkGroupPost(post, emailSiteOrigin(), LABEL);
      if (posts.length) note(`Listas do grupo conferidas: ${posts.length}; e-mails na fila: ${emailed}.`);
      return emailed;
    }).catch(cause => logRouteError(LABEL, cause, { part: 'tick' }));
  };
  setTimeout(tick, FIRST_TICK_MS).unref?.();
  setInterval(tick, PRESENCE_TICK_MS).unref?.();
  return true;
}
