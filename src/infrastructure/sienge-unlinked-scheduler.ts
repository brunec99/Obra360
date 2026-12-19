import type { DailyCompanyLink, SiengeOption } from '../domain/daily-report';
import { SIENGE_ACCOUNTS, type SiengeAccount, type SiengeDailyMode, type SiengeLink } from '../domain/sienge-account';
import { brasiliaClock } from '../domain/weekly-summary';
import type { UnlinkedNoticeWork, UnlinkedRecipient } from './email/sienge-unlinked-email';
import { logRouteError } from './log';
import type { UnlinkedRow } from './repositories/supabase/sienge-unlinked-repository';

/** Aviso de empresa sem ligação com o Sienge (14/12/2026, regras 6 e 9 do modelo "sugerir, avisar e confirmar"). Um
 * temporizador dentro do próprio servidor do Obra 360 (como o do resumo semanal e o das listas do grupo, iniciado por
 * `src/instrumentation.ts`), de segunda a sábado, das 07:00 às 20:00 de Brasília, a cada 30 minutos:
 * 1. confere cada obra ativa ligada a um empreendimento do Sienge (com a conta configurada no servidor): as empresas
 *    (ou funções, na obra por função) da lista de presença dos últimos 30 dias sem ligação nem nome igual no Sienge
 *    (`unlinkedCompanies`; o coringa não conta como ligação) vão para `sienge_unlinked_companies` (migração 0077), que
 *    alimenta o número no item 3.4 do menu do administrador. Obra cujo Sienge não respondeu fica como estava; obra
 *    que deixou de enviar (inativa, sem empreendimento) tem as linhas apagadas;
 * 2. põe na fila de e-mail do Obra 360 (`outbound_emails`, entregue pelo n8n da ATR; até a V1.37.2, a do Takt Hub) o
 *    e-mail das empresas ainda não avisadas para quem tem a permissão "Aviso de empresa sem ligação com o Sienge" e a
 *    obra: no máximo um por pessoa e por dia (a chave da fila leva o dia), com as empresas
 *    novas de todas as obras dela. A linha fica avisada quando pelo menos uma pessoa a recebeu; empresa que surgiu
 *    depois do e-mail do dia vai no do dia seguinte. Linha sem ninguém com a permissão fica pendente (e vai a log).
 * Nada aqui derruba o servidor; nenhum nome de empresa, de pessoa ou endereço vai a log. */

const LABEL = 'sienge-sem-ligacao';
export const UNLINKED_TICK_MS = 30 * 60_000;
const FIRST_TICK_MS = 3 * 60_000;
export const UNLINKED_WINDOW = { from: 7, to: 20 } as const;
const BUILD_KEY = 'apenas-para-o-build';
type Env = Record<string, string | undefined>;
/** Ver `weekly-summary-scheduler.ts`: no servidor da ATR a URL só existe como foi gravada no build. */
const BUILT_SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;

export function unlinkedSchedulerBlocker(env: Env, supabaseUrl: string | undefined = BUILT_SUPABASE_URL): string | null {
  if (env.NODE_ENV !== 'production') return 'fora de produção';
  if (env.NEXT_RUNTIME && env.NEXT_RUNTIME !== 'nodejs') return 'runtime sem Node';
  if (env.NEXT_PHASE === 'phase-production-build') return 'durante o build';
  if (env.SIENGE_UNLINKED_DISABLED === '1' || env.SIENGE_UNLINKED_DISABLED === 'true') return 'SIENGE_UNLINKED_DISABLED ligada';
  if (!(supabaseUrl || env.NEXT_PUBLIC_SUPABASE_URL)) return 'sem NEXT_PUBLIC_SUPABASE_URL';
  if (!env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY === BUILD_KEY) return 'sem SUPABASE_SERVICE_ROLE_KEY';
  return null;
}

/** De segunda a sábado, das 07:00 às 19:59 de Brasília. Puro. */
export function unlinkedWindowOpen(now: Date): boolean {
  const { weekday, hour } = brasiliaClock(now);
  return weekday >= 1 && weekday <= 6 && hour >= UNLINKED_WINDOW.from && hour < UNLINKED_WINDOW.to;
}

/** O dia `days` dias antes (AAAA-MM-DD), sem fuso: só conta dias. */
export const daysBefore = (day: string, days: number) => {
  const at = new Date(`${day}T12:00:00Z`);
  at.setUTCDate(at.getUTCDate() - days);
  return at.toISOString().slice(0, 10);
};

export interface UnlinkedTickState {
  running?: boolean;
  /** A tabela da 0077 não respondeu: registrado uma vez, sem repetir a cada ciclo. */
  notedMissing?: boolean;
  /** Nenhuma conta do Sienge neste servidor: registrado uma vez. */
  notedNoSienge?: boolean;
  /** Dia de Brasília de `sentTo`. */
  sentDay?: string;
  /** Quem já recebeu (ou a fila já tinha) o e-mail do dia: não se tenta de novo até o dia seguinte. */
  sentTo?: Set<string>;
  /** Último registro de linhas sem destinatário (`dia:quantidade`), para não repetir a cada ciclo. */
  notedOrphans?: string;
}

/** Um ciclo: fora da janela não faz nada; um de cada vez; vira o dia, esquece quem recebeu. `work` vem de fora
 * para o teste. */
export async function unlinkedTick(
  now: Date,
  state: UnlinkedTickState,
  work: (day: string) => Promise<unknown>,
): Promise<'closed' | 'skipped' | 'done'> {
  if (!unlinkedWindowOpen(now)) return 'closed';
  if (state.running) return 'skipped';
  const day = brasiliaClock(now).day;
  if (state.sentDay !== day) {
    state.sentDay = day;
    state.sentTo = new Set();
  }
  state.running = true;
  try {
    await work(day);
    return 'done';
  } finally {
    state.running = false;
  }
}

/** O que o e-mail precisa saber de cada obra conferida neste ciclo. */
export interface UnlinkedWorkContext {
  workId: string;
  name: string;
  mode: SiengeDailyMode;
  /** O coringa válido da conta (nome no Sienge), ou nulo. */
  wildcard: string | null;
}

export interface UnlinkedDelivery {
  recipient: UnlinkedRecipient;
  works: UnlinkedNoticeWork[];
  /** As linhas novas que este e-mail leva (marcadas como avisadas se a fila o aceitar). */
  rows: UnlinkedRow[];
}

/** Quem recebe o quê (regra 9). Só entram as obras conferidas neste ciclo (`contexts`): obra cujo Sienge não
 * respondeu fica para o ciclo seguinte, para o e-mail não dizer coringa errado. Cada pessoa recebe as empresas novas
 * (`notifiedAt` nulo) das obras dela, mais quantas já avisadas continuam sem ligação nessas obras; quem está em
 * `skip` (já recebeu hoje) fica de fora. `orphans`: linhas novas sem ninguém com a permissão e a obra. Puro. */
export function planUnlinkedNotices(
  rows: readonly UnlinkedRow[],
  contexts: ReadonlyMap<string, UnlinkedWorkContext>,
  recipients: readonly UnlinkedRecipient[],
  skip: ReadonlySet<string> = new Set(),
): { deliveries: UnlinkedDelivery[]; orphans: UnlinkedRow[] } {
  const fresh = new Map<string, UnlinkedRow[]>();
  const older = new Map<string, number>();
  for (const row of rows) {
    if (!contexts.has(row.workId)) continue;
    if (row.notifiedAt === null) fresh.set(row.workId, [...(fresh.get(row.workId) ?? []), row]);
    else older.set(row.workId, (older.get(row.workId) ?? 0) + 1);
  }
  const reached = new Set<string>();
  const deliveries: UnlinkedDelivery[] = [];
  for (const recipient of recipients) {
    const workIds = [...new Set(recipient.workIds)].filter(id => fresh.has(id));
    for (const id of workIds) reached.add(id);
    if (!workIds.length || skip.has(recipient.id)) continue;
    const works = workIds
      .map(id => {
        const context = contexts.get(id)!;
        const own = [...fresh.get(id)!].sort(
          (a, b) => b.personDays - a.personDays || a.company.localeCompare(b.company, 'pt-BR') || a.companyKey.localeCompare(b.companyKey),
        );
        return {
          workId: id,
          workName: context.name,
          mode: context.mode,
          wildcard: context.wildcard,
          companies: own.map(row => ({ company: row.company, since: row.firstSeen, personDays: row.personDays })),
          older: older.get(id) ?? 0,
          rows: own,
        };
      })
      .sort((a, b) => a.workName.localeCompare(b.workName, 'pt-BR') || a.workId.localeCompare(b.workId));
    deliveries.push({
      recipient,
      works: works.map(({ rows: _rows, ...work }) => work),
      rows: works.flatMap(work => work.rows),
    });
  }
  const orphans = [...fresh.entries()].filter(([id]) => !reached.has(id)).flatMap(([, list]) => list);
  return { deliveries, orphans };
}

/** O primeiro nome, para a saudação. */
/** O que o ciclo faz com uma obra (15/12/2026). `apagar` só pelo que está no banco (obra inativa ou sem empreendimento),
 * que é igual em qualquer servidor. Conta do Sienge sem as variáveis NESTE servidor = `pular`, sem tocar nas linhas: em
 * 15/12/2026 a homologação, com o mesmo banco e sem o Sienge, apagou minutos depois as 83 linhas que a produção tinha
 * acabado de gravar. */
export function unlinkedWorkAction(
  work: { active: boolean | null },
  link: Pick<SiengeLink, 'account' | 'buildingId'> | null,
  configured: (account: SiengeAccount) => boolean,
): 'conferir' | 'apagar' | 'pular' {
  if (work.active === false) return 'apagar';
  if (!link) return 'pular';
  if (link.buildingId === null) return 'apagar';
  return configured(link.account) ? 'conferir' : 'pular';
}

export const firstNameOf = (name: string) => name.trim().split(/\s+/)[0] ?? '';

// ─── O ciclo de verdade (servidor) ──────────────────────────────────────────────

type Note = (message: string, context?: Record<string, unknown>) => void;

/** Confere as obras e enfileira os e-mails do dia. Lança só o que impede o ciclo inteiro (ler as obras); cada obra
 * e cada pessoa que falha vira uma linha de log, e o resto segue. */
async function scanAndNotify(state: UnlinkedTickState, day: string, note: Note): Promise<void> {
  const [
    { getServiceClient },
    repo,
    { loadCompanyLinks, loadSiengeLink },
    { loadHeadcountRange },
    { siengeAccountConfigured },
    { listDailyReportTypes, listDailyResources },
    { UNLINKED_LOOKBACK_DAYS, unlinkedCompanies },
    { wildcardOption },
    email,
    { emailSiteOrigin },
  ] = await Promise.all([
    import('./repositories/supabase/client'),
    import('./repositories/supabase/sienge-unlinked-repository'),
    import('./repositories/supabase/daily-report-repository'),
    import('./repositories/supabase/headcount-repository'),
    import('./integrations/sienge/client'),
    import('./integrations/sienge/daily-report'),
    import('../domain/sienge-crew-match'),
    import('../domain/sienge-daily-report'),
    import('./email/sienge-unlinked-email'),
    import('./public-origin'),
  ]);
  // Servidor sem nenhuma conta do Sienge (a homologação, 15/12/2026): o ciclo não faz nada. Nem apaga o que a produção
  // gravou, nem manda o e-mail com o endereço deste servidor.
  if (!SIENGE_ACCOUNTS.some(siengeAccountConfigured)) {
    if (!state.notedNoSienge) note('Aviso de empresa sem ligação parado: nenhuma conta do Sienge configurada neste servidor.');
    state.notedNoSienge = true;
    return;
  }
  const client = getServiceClient();
  const nowIso = new Date().toISOString();
  const from = daysBefore(day, UNLINKED_LOOKBACK_DAYS - 1);

  const read = await client.from('works').select('id, name, active');
  if (read.error) throw new Error(`Falha ao ler as obras (${read.error.code ?? 'sem código'}).`);
  const works = (read.data ?? []) as { id: string; name: string | null; active: boolean | null }[];

  // Quais obras enviam ao Sienge. Obra cuja ligação não deu para ler não entra em nenhuma das duas listas.
  const eligible: { id: string; name: string; link: SiengeLink }[] = [];
  const ineligible = new Set<string>();
  for (const work of works) {
    if (unlinkedWorkAction(work, null, siengeAccountConfigured) === 'apagar') {
      ineligible.add(work.id);
      continue;
    }
    try {
      const link = await loadSiengeLink(work.id);
      const action = unlinkedWorkAction(work, link, siengeAccountConfigured);
      if (action === 'apagar') ineligible.add(work.id);
      else if (action === 'conferir') eligible.push({ id: work.id, name: work.name ?? '', link });
    } catch (cause) {
      logRouteError(LABEL, cause, { part: 'ligacao', workId: work.id });
    }
  }

  // A tabela existe? Sem ela (0077 não aplicada), nada de ler o Sienge à toa a cada 30 minutos.
  if (eligible.length) {
    if ((await repo.countUnlinkedForWork(eligible[0].id)) === null) {
      if (!state.notedMissing) note('Aviso de empresa sem ligação parado: a tabela da migração 0077 não respondeu.');
      state.notedMissing = true;
      return;
    }
    state.notedMissing = false;
  }

  // Listas do ciclo, uma leitura por conta (e por empreendimento, na obra por função). A falha fica guardada também:
  // com o Sienge fora, uma tentativa por conta, não uma por obra.
  const links = new Map<SiengeAccount, Promise<DailyCompanyLink[]>>();
  const types = new Map<string, Promise<SiengeOption[]>>();
  const linksOf = (account: SiengeAccount) => {
    if (!links.has(account)) links.set(account, loadCompanyLinks(account));
    return links.get(account)!;
  };
  const typesOf = ({ account, buildingId, crewMode }: SiengeLink) => {
    const key = crewMode === 'resource' ? `${account}:resources:${buildingId}` : `${account}:types`;
    if (!types.has(key))
      types.set(
        key,
        crewMode === 'resource' && buildingId !== null
          ? listDailyResources(buildingId, account).then(list => list.crewTypes)
          : listDailyReportTypes(account).then(list => list.crewTypes),
      );
    return types.get(key)!;
  };

  const contexts = new Map<string, UnlinkedWorkContext>();
  let failed = 0;
  let noList = 0;
  for (const { id, name, link } of eligible) {
    try {
      const [accountLinks, crewTypes] = await Promise.all([linksOf(link.account), typesOf(link)]);
      // Lista vazia: não se sabe o que casa pelo nome. A obra fica como estava, sem apagar o que já se sabia.
      if (!crewTypes.length) {
        noList++;
        continue;
      }
      const { entries } = await loadHeadcountRange(id, from, day);
      const companies = unlinkedCompanies(entries, accountLinks, crewTypes, link.crewMode);
      if (!(await repo.replaceUnlinkedForWork(link.account, id, companies, nowIso))) {
        if (!state.notedMissing) note('Aviso de empresa sem ligação parado: a tabela da migração 0077 não respondeu.');
        state.notedMissing = true;
        return;
      }
      const wildcard = wildcardOption(accountLinks, crewTypes);
      contexts.set(id, { workId: id, name, mode: link.crewMode, wildcard: wildcard?.valid ? wildcard.label : null });
    } catch (cause) {
      failed++;
      logRouteError(LABEL, cause, { part: 'obra', workId: id, account: link.account });
    }
  }

  let rows = await repo.listUnlinkedRows();
  // Obra que deixou de enviar ao Sienge (inativa, sem empreendimento, conta sem configuração): o número some do menu.
  const stale = [...new Set(rows.filter(row => ineligible.has(row.workId)).map(row => row.workId))];
  for (const workId of stale) {
    try {
      await repo.replaceUnlinkedForWork(rows.find(row => row.workId === workId)!.account, workId, [], nowIso);
      rows = rows.filter(row => row.workId !== workId);
    } catch (cause) {
      logRouteError(LABEL, cause, { part: 'limpar', workId });
    }
  }

  const sentTo = state.sentTo ?? (state.sentTo = new Set());
  const pending = rows.filter(row => row.notifiedAt === null && contexts.has(row.workId));
  let queued = 0;
  if (pending.length) {
    const recipients = await email.loadUnlinkedRecipients(client);
    const plan = planUnlinkedNotices(rows, contexts, recipients, sentTo);
    const origin = emailSiteOrigin();
    const delivered = new Map<string, UnlinkedRow>();
    for (const delivery of plan.deliveries) {
      const message = email.siengeUnlinkedEmail({
        works: delivery.works,
        siteOrigin: origin,
        firstName: firstNameOf(delivery.recipient.name),
      });
      if (!email.fitsSiengeUnlinkedLimits(message)) {
        logRouteError(LABEL, new Error('E-mail de empresa sem ligação fora do limite da fila.'), {
          part: 'email',
          toUserId: delivery.recipient.id,
        });
        continue;
      }
      try {
        const { created } = await email.enqueueSiengeUnlinkedEmail(client, message, day, delivery.recipient.id);
        sentTo.add(delivery.recipient.id);
        if (!created) continue;
        queued++;
        for (const row of delivery.rows) delivered.set(`${row.account}|${row.workId}|${row.companyKey}`, row);
      } catch (cause) {
        logRouteError(LABEL, cause, { part: 'email', toUserId: delivery.recipient.id });
      }
    }
    if (delivered.size) await repo.markUnlinkedNotified([...delivered.values()], nowIso);
    const orphanNote = `${day}:${plan.orphans.length}`;
    if (plan.orphans.length && state.notedOrphans !== orphanNote) {
      state.notedOrphans = orphanNote;
      note('Empresas sem ligação sem ninguém para avisar: falta dar a permissão a alguém com a obra.', {
        rows: plan.orphans.length,
        works: new Set(plan.orphans.map(row => row.workId)).size,
      });
    }
  }
  if (queued || failed)
    note('Empresas sem ligação conferidas.', {
      works: contexts.size,
      failed,
      withoutList: noList,
      unlinked: rows.filter(row => contexts.has(row.workId)).length,
      emails: queued,
    });
}

const STARTED = Symbol.for('obra360.siengeUnlinkedScheduler');

export function startSiengeUnlinkedScheduler(env: Env = process.env, supabaseUrl: string | undefined = BUILT_SUPABASE_URL): boolean {
  const blocker = unlinkedSchedulerBlocker(env, supabaseUrl);
  const note: Note = (message, context = {}) =>
    console.log(JSON.stringify({ level: 'info', route: LABEL, at: new Date().toISOString(), message, ...context }));
  if (blocker) {
    if (env.NODE_ENV === 'production' && env.NEXT_PHASE !== 'phase-production-build')
      note(`Aviso de empresa sem ligação desligado: ${blocker}.`);
    return false;
  }
  const holder = globalThis as unknown as Record<symbol, boolean | undefined>;
  if (holder[STARTED]) return false;
  holder[STARTED] = true;
  note('Aviso de empresa sem ligação com o Sienge ligado: a cada 30 minutos, de segunda a sábado, das 07:00 às 20:00.');
  const state: UnlinkedTickState = {};
  const tick = () => {
    unlinkedTick(new Date(), state, day => scanAndNotify(state, day, note)).catch(cause => logRouteError(LABEL, cause, { part: 'tick' }));
  };
  setTimeout(tick, FIRST_TICK_MS).unref?.();
  setInterval(tick, UNLINKED_TICK_MS).unref?.();
  return true;
}
