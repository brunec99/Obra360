import {
  DAILY_REMINDER_LOOKBACK_DAYS,
  dailyDayView,
  dailyPendingDays,
  dailyReminderSlotAt,
  dailyResponsibleBlock,
  isDailyReminderDay,
  type DailyDayView,
  type DailyReminderSlot,
  type DailyReportBrief,
} from '../domain/daily-reminder';
import type { LobCalendar } from '../domain/lob-calendar';
import { addDays, type LocalDate } from '../domain/long-term-plan';
import { SIENGE_ACCOUNTS, type SiengeAccount, type SiengeLink } from '../domain/sienge-account';
import { brasiliaClock } from '../domain/weekly-summary';
import type { DailyReminderEmail, DailyReminderEmailInput } from './email/daily-reminder-email';
import { logRouteError } from './log';
import type { DailyReminderPerson } from './repositories/supabase/daily-responsible-repository';

/** Lembrete do Diário de Obra às 10h e às 15h (20/12/2026, modelo aprovado pelo usuário com as 11 regras de
 * https://claude.ai/artifact/Dae4xbLonZShWQb1pUBX2r). Um temporizador dentro do próprio servidor do Obra 360 (como o
 * do resumo semanal e o do aviso de empresa sem ligação, iniciado por `src/instrumentation.ts`), que confere o
 * relógio de Brasília a cada 5 minutos e só age das 10:00 às 10:59 e das 15:00 às 15:59 (regra 9):
 * 1. lê quem é responsável pelo diário de cada obra (`daily_report_responsibles`, migração 0082, marcados em
 *    Configurações da obra);
 * 2. fica só com as obras ativas (regra 7), ligadas a um empreendimento do Sienge com a conta configurada neste
 *    servidor (regra 8) e em dia de trabalho no calendário da obra, menos os feriados nacionais (regra 4);
 * 3. lê os diários dessas obras de hoje e dos 7 dias antes (regras 3 e 5) e monta, para cada pessoa que ainda pode
 *    enviar o diário da obra (`dailyResponsibleBlock`, regra 2), UM e-mail com todas as obras dela (regra 7), que vai
 *    sempre, enviado ou não (regra 6);
 * 4. põe o e-mail na fila do Obra 360 (`outbound_emails`, entregue pelo n8n da ATR, `docs/email.md`). A chave leva o
 *    dia, o horário e a pessoa: a fila recusa a segunda, mesmo depois de o servidor reiniciar no meio da hora.
 * Quem já foi atendido no horário (e-mail na fila, ou a fila já tinha a chave) não é tentado de novo; os ciclos
 * seguintes da hora só refazem o que falhou, e depois que todos foram atendidos a hora não faz mais nada. Passada a
 * hora, o lembrete daquele horário não sai mais (regra 9). Servidor sem nenhuma conta do Sienge (a homologação, que usa
 * o mesmo banco) não faz nada: mandaria o e-mail com o endereço dela. Sem variável nova no servidor. Nada aqui derruba
 * o servidor; nenhum nome de pessoa, de obra nem endereço vai a log, só ids e contagens. */

const LABEL = 'diario-lembrete';
export const DAILY_REMINDER_TICK_MS = 5 * 60_000;
const FIRST_TICK_MS = 2 * 60_000;
/** Dos 45 minutos em diante, quem tem uma obra que falhou recebe o lembrete com as obras que deram certo, para não
 * ficar sem nenhum. O minuto de Brasília é o do UTC: o fuso é de horas inteiras (UTC−3, sem horário de verão). */
export const DAILY_REMINDER_LAST_CALL_MINUTE = 45;
const BUILD_KEY = 'apenas-para-o-build';
type Env = Record<string, string | undefined>;
/** Ver `weekly-summary-scheduler.ts`: no servidor da ATR a URL só existe como foi gravada no build. */
const BUILT_SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;

/** Por que o agendador não roda neste processo; `null` = roda. Sem chave para desligar (decisão de 20/12/2026: nenhuma
 * variável nova); quem não deve mandar é o servidor sem Sienge, e isso se confere no ciclo. Puro. */
export function dailyReminderSchedulerBlocker(env: Env, supabaseUrl: string | undefined = BUILT_SUPABASE_URL): string | null {
  if (env.NODE_ENV !== 'production') return 'fora de produção';
  if (env.NEXT_RUNTIME && env.NEXT_RUNTIME !== 'nodejs') return 'runtime sem Node';
  if (env.NEXT_PHASE === 'phase-production-build') return 'durante o build';
  if (!(supabaseUrl || env.NEXT_PUBLIC_SUPABASE_URL)) return 'sem NEXT_PUBLIC_SUPABASE_URL';
  if (!env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY === BUILD_KEY) return 'sem SUPABASE_SERVICE_ROLE_KEY';
  return null;
}

/** O lembrete da hora (dia de Brasília e horário), ou `null` fora das 10h e das 15h. `lastCall` a partir dos 45
 * minutos. Puro. */
export function dailyReminderDue(now: Date): { day: LocalDate; slot: DailyReminderSlot; lastCall: boolean } | null {
  const { day, hour } = brasiliaClock(now);
  const slot = dailyReminderSlotAt(hour);
  return slot === null ? null : { day, slot, lastCall: now.getUTCMinutes() >= DAILY_REMINDER_LAST_CALL_MINUTE };
}

export interface DailyReminderTickState {
  running?: boolean;
  /** A tabela da 0082 não respondeu: registrado uma vez, sem repetir a cada horário. */
  notedMissing?: boolean;
  /** Nenhuma conta do Sienge neste servidor: registrado uma vez. */
  notedNoSienge?: boolean;
  /** `dia:horário` de `handled` e `complete`. */
  slotKey?: string;
  /** Quem já foi atendido neste horário (e-mail na fila, a fila já tinha, ou nada a mandar). */
  handled?: Set<string>;
  /** Todos atendidos: o resto da hora não lê mais nada. */
  complete?: boolean;
}

/** Um ciclo: fora das 10h e das 15h não faz nada; um de cada vez; horário novo esquece quem foi atendido; horário já
 * completo não lê nada. `run` devolve se todos foram atendidos; vem de fora para o teste. */
export async function dailyReminderTick(
  now: Date,
  state: DailyReminderTickState,
  run: (day: LocalDate, slot: DailyReminderSlot, lastCall: boolean) => Promise<boolean>,
): Promise<'closed' | 'skipped' | 'complete' | 'done'> {
  const due = dailyReminderDue(now);
  if (!due) return 'closed';
  if (state.running) return 'skipped';
  const key = `${due.day}:${due.slot}`;
  if (state.slotKey !== key) {
    state.slotKey = key;
    state.handled = new Set();
    state.complete = false;
  }
  if (state.complete) return 'complete';
  state.running = true;
  try {
    state.complete = (await run(due.day, due.slot, due.lastCall)) === true;
    return 'done';
  } finally {
    state.running = false;
  }
}

/** Por que a obra fica fora do lembrete, ou `null` se entra. Chamada duas vezes: sem a ligação (obra que não existe
 * mais ou inativa, regra 7, nem lê o Sienge) e com ela (sem empreendimento, regra 8; conta sem as variáveis NESTE
 * servidor). Obra com `active` nulo conta como ativa, como nos outros agendadores. Puro. */
export function dailyReminderWorkSkip(
  work: { active: boolean | null } | undefined,
  link?: Pick<SiengeLink, 'account' | 'buildingId'>,
  configured?: (account: SiengeAccount) => boolean,
): 'sem-obra' | 'inativa' | 'sem-empreendimento' | 'conta-fora-deste-servidor' | null {
  if (!work) return 'sem-obra';
  if (work.active === false) return 'inativa';
  if (!link) return null;
  if (link.buildingId === null) return 'sem-empreendimento';
  return configured && !configured(link.account) ? 'conta-fora-deste-servidor' : null;
}

/** O que o e-mail precisa saber de cada obra que entra no lembrete deste horário. */
export interface DailyReminderWorkContext {
  workId: string;
  name: string;
  code: string;
  today: DailyDayView;
  pending: DailyDayView[];
}

/** A obra no formato do e-mail, com o diário de hoje e os dias sem envio (regras 3 e 5). Puro. */
export function dailyReminderWorkContext(
  work: { id: string; name: string | null; code: string | null },
  day: LocalDate,
  reports: ReadonlyMap<LocalDate, DailyReportBrief>,
  calendar?: LobCalendar,
): DailyReminderWorkContext {
  return {
    workId: work.id,
    name: work.name ?? '',
    code: work.code ?? '',
    today: dailyDayView(day, reports.get(day)),
    pending: dailyPendingDays(day, reports, calendar),
  };
}

export interface DailyReminderDelivery {
  person: DailyReminderPerson;
  /** Em ordem de nome da obra. */
  works: DailyReminderWorkContext[];
}

/** Quem recebe o quê (regras 2 e 7). Só entram as obras de `contexts` (as que passaram por todas as conferências neste
 * ciclo). Cada pessoa recebe um e-mail com as obras de que é responsável e cujo diário ainda pode enviar; quem está em
 * `skip` (já atendido no horário, ou esperando uma obra que falhou) fica de fora. `blocked` conta os pares obra ×
 * pessoa marcados que perderam o direito (perfil de consulta, sem o 3.4, sem a obra, perfil apagado). Puro. */
export function planDailyReminders(
  responsibles: readonly { workId: string; profileId: string }[],
  people: readonly DailyReminderPerson[],
  contexts: ReadonlyMap<string, DailyReminderWorkContext>,
  skip: ReadonlySet<string> = new Set(),
): { deliveries: DailyReminderDelivery[]; blocked: number } {
  const byId = new Map(people.map(person => [person.id, person]));
  const worksOf = new Map<string, Set<string>>();
  let blocked = 0;
  for (const { workId, profileId } of responsibles) {
    if (!contexts.has(workId) || skip.has(profileId)) continue;
    const person = byId.get(profileId);
    if (!person || dailyResponsibleBlock(person, workId) !== null) {
      blocked++;
      continue;
    }
    worksOf.set(profileId, (worksOf.get(profileId) ?? new Set()).add(workId));
  }
  const deliveries = [...worksOf.entries()]
    .map(([profileId, ids]) => ({
      person: byId.get(profileId)!,
      works: [...ids]
        .map(id => contexts.get(id)!)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.workId.localeCompare(b.workId)),
    }))
    .sort((a, b) => a.person.name.localeCompare(b.person.name, 'pt-BR') || a.person.id.localeCompare(b.person.id));
  return { deliveries, blocked };
}

/** O primeiro nome, para a saudação. */
const firstNameOf = (name: string) => name.trim().split(/\s+/)[0] || undefined;

// ─── O ciclo (com as leituras de fora, para o teste) ────────────────────────────

/** As leituras e a fila de um ciclo. No servidor vêm dos repositórios (`loadDeps`); no teste, de mentira. */
export interface DailyReminderDeps {
  /** A conta do Sienge tem as variáveis neste servidor. */
  configured: (account: SiengeAccount) => boolean;
  /** Os responsáveis de todas as obras; `null` sem a tabela da 0082. */
  loadResponsibles: () => Promise<readonly { workId: string; profileId: string }[] | null>;
  loadWorks: (
    ids: readonly string[],
  ) => Promise<readonly { id: string; name: string | null; code: string | null; active: boolean | null }[]>;
  loadSiengeLink: (workId: string) => Promise<Pick<SiengeLink, 'account' | 'buildingId'>>;
  loadCalendar: (workId: string) => Promise<LobCalendar | undefined>;
  loadReports: (workIds: readonly string[], from: LocalDate, to: LocalDate) => Promise<Map<string, Map<LocalDate, DailyReportBrief>>>;
  loadPeople: (ids: readonly string[]) => Promise<DailyReminderPerson[]>;
  render: (input: DailyReminderEmailInput) => DailyReminderEmail;
  fits: (email: DailyReminderEmail) => boolean;
  enqueue: (email: DailyReminderEmail, day: LocalDate, slot: DailyReminderSlot, personId: string) => Promise<{ created: boolean }>;
  siteOrigin: string | undefined;
}

type Note = (message: string, context?: Record<string, unknown>) => void;

/** O lembrete de um horário. Devolve se todos os responsáveis foram atendidos (o resto da hora não faz nada). Lança só
 * o que impede o ciclo inteiro (ler os responsáveis, as obras, os diários, as pessoas): o ciclo seguinte tenta de novo.
 * Cada obra e cada pessoa que falha vira uma linha de log, e o resto segue. */
export async function runDailyReminderSlot(
  deps: DailyReminderDeps,
  state: DailyReminderTickState,
  day: LocalDate,
  slot: DailyReminderSlot,
  note: Note,
  lastCall = false,
): Promise<boolean> {
  // Servidor sem nenhuma conta do Sienge (a homologação, com o mesmo banco): o lembrete não sai daqui.
  if (!SIENGE_ACCOUNTS.some(deps.configured)) {
    if (!state.notedNoSienge) note('Lembrete do Diário de Obra parado: nenhuma conta do Sienge configurada neste servidor.');
    state.notedNoSienge = true;
    return true;
  }
  const responsibles = await deps.loadResponsibles();
  if (responsibles === null) {
    if (!state.notedMissing) note('Lembrete do Diário de Obra parado: a tabela da migração 0082 não respondeu.');
    state.notedMissing = true;
    return true;
  }
  state.notedMissing = false;
  const handled = state.handled ?? (state.handled = new Set());
  const wanted = responsibles.filter(row => !handled.has(row.profileId));
  if (!wanted.length) return true;

  const workIds = [...new Set(wanted.map(row => row.workId))];
  const works = new Map((await deps.loadWorks(workIds)).map(work => [work.id, work]));
  const failedWorks = new Set<string>();
  const ready: { work: { id: string; name: string | null; code: string | null }; calendar: LobCalendar | undefined }[] = [];
  for (const id of workIds) {
    const work = works.get(id);
    if (dailyReminderWorkSkip(work)) continue;
    try {
      const link = await deps.loadSiengeLink(id);
      if (dailyReminderWorkSkip(work, link, deps.configured)) continue;
      const calendar = await deps.loadCalendar(id);
      if (!isDailyReminderDay(day, calendar)) continue;
      ready.push({ work: work!, calendar });
    } catch (cause) {
      failedWorks.add(id);
      logRouteError(LABEL, cause, { part: 'obra', workId: id, day, slot });
    }
  }

  const contexts = new Map<string, DailyReminderWorkContext>();
  if (ready.length) {
    const reports = await deps.loadReports(
      ready.map(({ work }) => work.id),
      addDays(day, -DAILY_REMINDER_LOOKBACK_DAYS),
      day,
    );
    for (const { work, calendar } of ready)
      contexts.set(work.id, dailyReminderWorkContext(work, day, reports.get(work.id) ?? new Map(), calendar));
  }

  // Quem tem uma obra que falhou espera o ciclo seguinte, para o e-mail ir com todas; nos últimos minutos da hora, vai
  // com as que deram certo.
  const withFailedWork = new Set(wanted.filter(row => failedWorks.has(row.workId)).map(row => row.profileId));
  const waiting = lastCall ? new Set<string>() : withFailedWork;
  const people = contexts.size
    ? await deps.loadPeople([...new Set(wanted.filter(row => contexts.has(row.workId)).map(row => row.profileId))])
    : [];
  const { deliveries, blocked } = planDailyReminders(wanted, people, contexts, waiting);

  const failedPeople = new Set<string>();
  const queuedPeople = new Set<string>();
  let queued = 0;
  let already = 0;
  for (const { person, works: own } of deliveries) {
    const email = deps.render({
      day,
      slot,
      works: own.map(work => ({ workId: work.workId, workName: work.name, workCode: work.code, today: work.today, pending: work.pending })),
      siteOrigin: deps.siteOrigin,
      firstName: firstNameOf(person.name),
    });
    if (!deps.fits(email)) {
      // Não muda no ciclo seguinte: registra e dá a pessoa por atendida, sem repetir o log a cada 5 minutos.
      logRouteError(LABEL, new Error('Lembrete do Diário de Obra fora do limite da fila.'), {
        part: 'email',
        toUserId: person.id,
        day,
        slot,
      });
      continue;
    }
    try {
      const { created } = await deps.enqueue(email, day, slot, person.id);
      queuedPeople.add(person.id);
      if (created) queued++;
      else already++;
    } catch (cause) {
      failedPeople.add(person.id);
      logRouteError(LABEL, cause, { part: 'email', toUserId: person.id, day, slot });
    }
  }
  // Atendido: o e-mail entrou na fila (ou ela já o tinha), ou não havia nada a mandar (obras fora do lembrete, perdeu o
  // direito). Quem falhou na fila, ou tem obra que falhou e nada foi para a fila, tenta de novo no ciclo seguinte.
  for (const row of wanted) {
    const id = row.profileId;
    if (queuedPeople.has(id) || (!failedPeople.has(id) && !withFailedWork.has(id))) handled.add(id);
  }

  if (queued || already || failedWorks.size || failedPeople.size)
    note('Lembrete do Diário de Obra.', {
      day,
      slot,
      works: contexts.size,
      emails: queued,
      alreadyQueued: already,
      blocked,
      failedWorks: failedWorks.size,
      failedEmails: failedPeople.size,
      waiting: waiting.size,
    });
  return responsibles.every(row => handled.has(row.profileId));
}

/** As leituras de verdade, carregadas só na hora do ciclo: o servidor sobe sem carregar o Sienge nem a Linha de
 * Balanço. */
async function loadDeps(): Promise<DailyReminderDeps> {
  const [
    { getServiceClient },
    responsiblesRepo,
    { loadDailyReminderReports },
    { loadSiengeLink },
    { loadLobCalendar },
    { siengeAccountConfigured },
    email,
    { emailSiteOrigin },
  ] = await Promise.all([
    import('./repositories/supabase/client'),
    import('./repositories/supabase/daily-responsible-repository'),
    import('./repositories/supabase/daily-reminder-source'),
    import('./repositories/supabase/daily-report-repository'),
    import('./repositories/supabase/lob-repository'),
    import('./integrations/sienge/client'),
    import('./email/daily-reminder-email'),
    import('./public-origin'),
  ]);
  const client = getServiceClient();
  return {
    configured: siengeAccountConfigured,
    loadResponsibles: async () => {
      try {
        return await responsiblesRepo.loadAllDailyResponsibles(client);
      } catch (cause) {
        if (cause instanceof responsiblesRepo.DailyResponsiblesUnavailableError) return null;
        throw cause;
      }
    },
    loadWorks: async ids => {
      const { data, error } = await client
        .from('works')
        .select('id, name, code, active')
        .in('id', [...ids]);
      if (error) throw new Error(`Falha ao ler as obras (${error.code ?? 'sem código'}).`);
      return (data ?? []) as { id: string; name: string | null; code: string | null; active: boolean | null }[];
    },
    loadSiengeLink,
    loadCalendar: loadLobCalendar,
    loadReports: (ids, from, to) => loadDailyReminderReports(ids, from, to, client),
    loadPeople: ids => responsiblesRepo.loadPeopleByIds(ids, client),
    render: email.dailyReminderEmail,
    fits: email.fitsDailyReminderLimits,
    enqueue: (message, day, slot, personId) => email.enqueueDailyReminderEmail(client, message, day, slot, personId),
    siteOrigin: emailSiteOrigin(),
  };
}

const STARTED = Symbol.for('obra360.dailyReminderScheduler');

/** Inicia o temporizador uma vez por processo. O log diz ao subir se o agendador ligou ou por que não ligou. */
export function startDailyReminderScheduler(env: Env = process.env, supabaseUrl: string | undefined = BUILT_SUPABASE_URL): boolean {
  const blocker = dailyReminderSchedulerBlocker(env, supabaseUrl);
  const note: Note = (message, context = {}) =>
    console.log(JSON.stringify({ level: 'info', route: LABEL, at: new Date().toISOString(), message, ...context }));
  if (blocker) {
    if (env.NODE_ENV === 'production' && env.NEXT_PHASE !== 'phase-production-build')
      note(`Lembrete do Diário de Obra desligado: ${blocker}.`);
    return false;
  }
  const holder = globalThis as unknown as Record<symbol, boolean | undefined>;
  if (holder[STARTED]) return false;
  holder[STARTED] = true;
  note('Lembrete do Diário de Obra ligado: às 10h e às 15h de Brasília, nos dias de trabalho de cada obra.');
  const state: DailyReminderTickState = {};
  const tick = () => {
    dailyReminderTick(new Date(), state, async (day, slot, lastCall) =>
      runDailyReminderSlot(await loadDeps(), state, day, slot, note, lastCall),
    ).catch(cause => logRouteError(LABEL, cause, { part: 'tick' }));
  };
  setTimeout(tick, FIRST_TICK_MS).unref?.();
  setInterval(tick, DAILY_REMINDER_TICK_MS).unref?.();
  return true;
}
