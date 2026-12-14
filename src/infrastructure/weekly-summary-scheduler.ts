import { weeklySendDue } from '../domain/weekly-summary';
import { logRouteError } from './log';

/** Agendador do resumo semanal (12/11/2026, regra 20): um temporizador dentro do próprio servidor do Obra 360,
 * iniciado por `src/instrumentation.ts`. A cada 5 minutos confere o relógio de Brasília; no sábado, das 08:00
 * em diante, monta o resumo e o grava na fila de e-mail do Obra 360 (`outbound_emails`; quem entrega é o fluxo do
 * n8n da ATR, pela caixa aplicativo@, `docs/email.md`). Se o servidor estava fora do ar às 08:00, envia ao voltar,
 * ainda no sábado. Nunca duplica: a fila não grava de novo a mesma semana para a mesma pessoa (chave de
 * idempotência), e este processo lembra a semana que já enviou. Qualquer falha vai para o log e a
 * tentativa se repete no ciclo seguinte; nada aqui derruba o servidor. */

const LABEL = 'resumo-semanal';
export const WEEKLY_TICK_MS = 5 * 60_000;
const FIRST_TICK_MS = 30_000;
/** A chave de serviço que o Dockerfile passa só para o `next build` passar. */
const BUILD_KEY = 'apenas-para-o-build';

type Env = Record<string, string | undefined>;

/** A URL do Supabase como o build a gravou. O Next troca `process.env.NEXT_PUBLIC_*` pelo valor só quando o acesso
 * é escrito por extenso, como aqui (e em `getServiceClient`); o container do servidor da ATR recebe essa variável
 * só no build, não em execução. Até 01/12/2026 o agendador lia `env.NEXT_PUBLIC_SUPABASE_URL` do objeto
 * `process.env`, que o Next não troca: no servidor dava vazio, o agendador nunca ligou e nenhum resumo de sábado
 * saiu (14, 21 e 28/11). */
const BUILT_SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;

/** Por que o agendador não roda neste processo; `null` = roda. Só em produção, no runtime Node, com as
 * credenciais do servidor, fora do build e sem `WEEKLY_SUMMARY_DISABLED=1`. Puro: a URL do Supabase vem de fora
 * (no servidor, a gravada no build), e só se usa a de `env` quando o build não gravou nenhuma. */
export function weeklySchedulerBlocker(env: Env, supabaseUrl: string | undefined = BUILT_SUPABASE_URL): string | null {
  if (env.NODE_ENV !== 'production') return 'fora de produção';
  if (env.NEXT_RUNTIME && env.NEXT_RUNTIME !== 'nodejs') return 'runtime sem Node';
  if (env.NEXT_PHASE === 'phase-production-build') return 'durante o build';
  if (env.WEEKLY_SUMMARY_DISABLED === '1' || env.WEEKLY_SUMMARY_DISABLED === 'true') return 'WEEKLY_SUMMARY_DISABLED ligada';
  if (!(supabaseUrl || env.NEXT_PUBLIC_SUPABASE_URL)) return 'sem NEXT_PUBLIC_SUPABASE_URL';
  if (!env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY === BUILD_KEY) return 'sem SUPABASE_SERVICE_ROLE_KEY';
  return null;
}

export const weeklySchedulerEnabled = (env: Env, supabaseUrl: string | undefined = BUILT_SUPABASE_URL): boolean =>
  weeklySchedulerBlocker(env, supabaseUrl) === null;

export type WeeklyTickOutcome = 'not-due' | 'already-sent' | 'sent' | 'retry' | 'skipped';
export interface WeeklyTickState {
  /** Semana (segunda-feira) que este processo já enviou por inteiro. */
  sentWeek?: string;
  /** Semana em que o motivo de não enviar (migração ausente, ninguém com a chave) já foi registrado. */
  notedWeek?: string;
  running?: boolean;
  /** Depois de uma falha, o próximo ciclo só tenta a partir desta hora (ms). A janela vai de sábado a segunda
   * (regra 12 do relatório semanal) e cada tentativa monta o relatório inteiro: sem o intervalo, uma falha
   * persistente refaria todas as leituras a cada 5 minutos por dois dias. */
  retryAt?: number;
}
export const WEEKLY_RETRY_MS = 30 * 60_000;
type SendResult =
  { status: 'migration-missing' } | { status: 'no-recipients' } | { status: 'sent'; recipients: number; created: number; failed: number };

/** Um ciclo. `send` e `log` vêm de fora para o teste. Sem destinatário ou sem a migração 0050, o ciclo não marca
 * a semana como enviada (alguém pode ligar a chave ainda no sábado) e registra o motivo uma vez por semana. */
export async function weeklyTick(
  now: Date,
  state: WeeklyTickState,
  send: (input: { week: string; today: string }) => Promise<SendResult>,
  log: (message: string, context: Record<string, unknown>) => void = () => {},
): Promise<WeeklyTickOutcome> {
  const due = weeklySendDue(now);
  if (!due) return 'not-due';
  if (state.sentWeek === due.week) return 'already-sent';
  if (state.running) return 'skipped';
  if (state.retryAt !== undefined && now.getTime() < state.retryAt) return 'skipped';
  state.running = true;
  try {
    let result: SendResult;
    try {
      result = await send(due);
    } catch (cause) {
      state.retryAt = now.getTime() + WEEKLY_RETRY_MS;
      throw cause;
    }
    if (result.status !== 'sent') {
      if (state.notedWeek !== due.week) {
        state.notedWeek = due.week;
        log(
          result.status === 'migration-missing'
            ? 'Resumo semanal não enviado: migração 0050 não aplicada.'
            : 'Resumo semanal não enviado: nenhum admin com a chave ligada.',
          { week: due.week },
        );
      }
      return 'skipped';
    }
    if (result.failed > 0) {
      state.retryAt = now.getTime() + WEEKLY_RETRY_MS;
      return 'retry';
    }
    state.retryAt = undefined;
    state.sentWeek = due.week;
    log('Resumo semanal enfileirado.', { week: due.week, recipients: result.recipients, created: result.created });
    return 'sent';
  } finally {
    state.running = false;
  }
}

const STARTED = Symbol.for('obra360.weeklySummaryScheduler');

/** Inicia o temporizador uma vez por processo. O envio é importado só na hora do ciclo, para o servidor subir
 * sem carregar as leituras do dashboard. Em produção, o log diz ao subir se o agendador ligou ou por que não
 * ligou: o defeito de novembro de 2026 passou três sábados sem deixar rastro. */
export function startWeeklySummaryScheduler(env: Env = process.env, supabaseUrl: string | undefined = BUILT_SUPABASE_URL): boolean {
  const blocker = weeklySchedulerBlocker(env, supabaseUrl);
  const note = (message: string) => console.log(JSON.stringify({ level: 'info', route: LABEL, at: new Date().toISOString(), message }));
  if (blocker) {
    if (env.NODE_ENV === 'production' && env.NEXT_PHASE !== 'phase-production-build')
      note(`Agendador do resumo semanal desligado: ${blocker}.`);
    return false;
  }
  const holder = globalThis as unknown as Record<symbol, boolean | undefined>;
  if (holder[STARTED]) return false;
  holder[STARTED] = true;
  note('Agendador do resumo semanal ligado: sábado, a partir das 08:00 de Brasília.');
  const state: WeeklyTickState = {};
  const tick = () => {
    weeklyTick(
      new Date(),
      state,
      async due => {
        const { sendWeeklySummary } = await import('./email/weekly-summary');
        const { emailSiteOrigin } = await import('./public-origin');
        return sendWeeklySummary({ ...due, origin: emailSiteOrigin() });
      },
      (message, context) => console.log(JSON.stringify({ level: 'info', route: LABEL, at: new Date().toISOString(), message, ...context })),
    ).catch(cause => logRouteError(LABEL, cause, { part: 'tick' }));
  };
  setTimeout(tick, FIRST_TICK_MS).unref?.();
  setInterval(tick, WEEKLY_TICK_MS).unref?.();
  return true;
}
