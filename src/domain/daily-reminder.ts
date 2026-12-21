/** Responsáveis pelo Diário de Obra e o lembrete das 10h e das 15h (20/12/2026, modelo aprovado pelo usuário com as 11
 * regras de https://claude.ai/artifact/Dae4xbLonZShWQb1pUBX2r). Tudo aqui é puro: o que é dia de lembrete, em que
 * situação está o diário de um dia, quais dias ficaram sem envio, o assunto do e-mail e quem pode ser responsável. O
 * agendador (`infrastructure/daily-reminder-scheduler.ts`) e o e-mail (`infrastructure/email/daily-reminder-email.ts`)
 * só juntam os dados e chamam estas funções.
 *
 * Regras do modelo que moram aqui:
 *  2. só pode ser responsável quem pode enviar o diário: tem o Diário de Obra (3.4) e não é Consulta;
 *  3. "enviado" é o diário do dia aceito pelo Sienge; as quatro situações são enviado, rascunho, recusado e não começado;
 *  4. 10h e 15h de Brasília, só nos dias de trabalho do calendário da obra (aba 1.1; padrão segunda a sexta), menos os
 *     dias sem trabalho dele e os feriados nacionais;
 *  5. os dois e-mails falam do diário de hoje e listam os dias de trabalho dos últimos 7 dias sem diário enviado;
 *  6. o e-mail sai sempre, e o assunto diz o resultado;
 *  9. o servidor tenta durante a hora do lembrete (até 10h59 e 15h59); passou, aquele não sai. */
import { isNationalHoliday } from './holidays';
import { isWorkingDay, type LobCalendar } from './lob-calendar';
import { addDays, type LocalDate } from './long-term-plan';
import type { DailyReportStatus } from './daily-report';

export const DAILY_REMINDER_SLOTS = [10, 15] as const;
export type DailyReminderSlot = (typeof DAILY_REMINDER_SLOTS)[number];
export const isDailyReminderSlot = (value: unknown): value is DailyReminderSlot =>
  typeof value === 'number' && (DAILY_REMINDER_SLOTS as readonly number[]).includes(value);

/** Quantos dias antes de hoje o e-mail olha para achar diário esquecido (regra 5). Hoje não conta: vai em cima. */
export const DAILY_REMINDER_LOOKBACK_DAYS = 7;

/** O tipo na fila `outbound_emails` (a 0076 só aceita `obra360.` + letras, números e `_`). */
export const DAILY_REMINDER_EMAIL_KIND = 'obra360.diario_lembrete';
/** Um e-mail por pessoa, por dia e por horário (regras 7 e 9): a fila recusa a mesma chave, mesmo depois de o servidor
 * reiniciar, então nunca saem dois iguais. */
export const dailyReminderEmailKey = (day: LocalDate, slot: DailyReminderSlot, userId: string) =>
  `${DAILY_REMINDER_EMAIL_KIND}:${day}:${slot}:${userId}`;
/** O começo das chaves de um dia e horário, para contar na fila quantos lembretes já saíram (a seção das Configurações). */
export const dailyReminderKeyPrefix = (day: LocalDate, slot: DailyReminderSlot) => `${DAILY_REMINDER_EMAIL_KIND}:${day}:${slot}:`;

/** O horário cuja hora é esta (regra 9): das 10:00 às 10:59 é o das 10h; das 15:00 às 15:59, o das 15h. */
export function dailyReminderSlotAt(hour: number): DailyReminderSlot | null {
  return DAILY_REMINDER_SLOTS.find(slot => slot === hour) ?? null;
}

/** Dia de lembrete na obra (regra 4): dia de trabalho no calendário da obra (sem calendário gravado, segunda a sexta)
 * e não feriado nacional. O calendário da Linha de Balanço pode não ter os feriados cadastrados, por isso o feriado
 * nacional sai sempre. */
export const isDailyReminderDay = (date: LocalDate, calendar?: LobCalendar) => isWorkingDay(date, calendar) && !isNationalHoliday(date);

// ─── Situação do diário de um dia (regra 3) ─────────────────────────────────────

export type DailyDayState = 'sent' | 'draft' | 'refused' | 'missing';

/** O que o lembrete precisa saber do diário de um dia, já com os nomes de quem gravou e de quem enviou. */
export interface DailyReportBrief {
  date: LocalDate;
  status: DailyReportStatus;
  /** Última recusa do Sienge, com a mensagem da tela; vazio quando não houve. */
  lastError: string;
  updatedAt: string;
  updatedByName: string;
  sentAt: string | null;
  sentByName: string;
  siengeId: number | null;
}

export interface DailyDayView {
  date: LocalDate;
  state: DailyDayState;
  /** Quando: o envio (enviado), a última gravação (rascunho e recusado). Nulo em "não começado". */
  at: string | null;
  /** Quem enviou (enviado) ou quem gravou por último (rascunho e recusado). Vazio quando não se sabe. */
  by: string;
  siengeId: number | null;
  /** A mensagem do Sienge, só em "recusado". */
  error: string;
}

export function dailyDayView(date: LocalDate, report: DailyReportBrief | null | undefined): DailyDayView {
  if (!report) return { date, state: 'missing', at: null, by: '', siengeId: null, error: '' };
  if (report.status === 'sent')
    return { date, state: 'sent', at: report.sentAt ?? report.updatedAt, by: report.sentByName, siengeId: report.siengeId, error: '' };
  const error = report.lastError.trim();
  return { date, state: error ? 'refused' : 'draft', at: report.updatedAt, by: report.updatedByName, siengeId: null, error };
}

/** Os dias de lembrete dos `lookback` dias antes de `today` que não têm diário enviado, do mais novo para o mais antigo
 * (regra 5). `reports` traz os diários da obra por data; o que não está lá é "não começado". */
export function dailyPendingDays(
  today: LocalDate,
  reports: ReadonlyMap<LocalDate, DailyReportBrief>,
  calendar?: LobCalendar,
  lookback = DAILY_REMINDER_LOOKBACK_DAYS,
): DailyDayView[] {
  const days: DailyDayView[] = [];
  for (let back = 1; back <= lookback; back++) {
    const date = addDays(today, -back);
    if (!isDailyReminderDay(date, calendar)) continue;
    const view = dailyDayView(date, reports.get(date));
    if (view.state !== 'sent') days.push(view);
  }
  return days;
}

// ─── Quem pode ser responsável (regra 2) ────────────────────────────────────────

export type DailyResponsibleBlock = 'consulta' | 'sem-diario' | 'sem-obra';

/** Por que a pessoa não pode ser responsável pelo diário da obra `workId`, ou `null` se pode: quem perdeu o acesso à
 * obra não recebe o lembrete dela; Consulta não envia o diário; quem não tem o Diário de Obra (3.4) liberado não abre a
 * tela. Administrador vê todos os módulos. Quem só desenvolve (lista `DEVELOPER_EMAILS`, pelo e-mail da sessão) não é
 * reconhecido aqui, porque o perfil não tem o e-mail: precisa do módulo marcado. Vale para a tela (só marca quem pode)
 * e para o agendador (marcado que deixou de poder não recebe). */
export function dailyResponsibleBlock(
  profile: { role: string; modules?: readonly string[] | null; workIds?: readonly string[] | null },
  workId?: string,
): DailyResponsibleBlock | null {
  if (workId !== undefined && !profile.workIds?.includes(workId)) return 'sem-obra';
  if (profile.role === 'viewer') return 'consulta';
  if (profile.role === 'admin') return null;
  return profile.modules?.includes('diario') ? null : 'sem-diario';
}

export const DAILY_RESPONSIBLE_BLOCK_TEXT: Record<DailyResponsibleBlock, string> = {
  consulta: 'Não pode enviar o diário: perfil de consulta',
  'sem-diario': 'Sem o Diário de Obra (3.4) liberado',
  'sem-obra': 'Perdeu o acesso à obra: não recebe o lembrete',
};

// ─── O assunto do e-mail (regra 6) ──────────────────────────────────────────────

/** AAAA-MM-DD → DD/MM. */
export const dayMonthOf = (date: LocalDate) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  return m ? `${m[3]}/${m[2]}` : date;
};

/** Até três obras no assunto pelo nome; mais que isso, a conta. */
const SUBJECT_NAMED_WORKS = 3;

/** "Diário de Obra de hoje (21/12): …", com o resultado do dia (regra 6):
 * - tudo enviado (inclusive a única obra) → "tudo enviado";
 * - uma obra só, sem envio → "Blentt não enviado";
 * - nenhuma enviada, várias obras → "2 obras sem envio";
 * - parte enviada, até 3 obras → "Blentt enviado · Mozine não enviado";
 * - parte enviada, mais de 3 → "3 de 5 obras sem envio". */
export function dailyReminderSubject(today: LocalDate, works: readonly { workName: string; sent: boolean }[]): string {
  const head = `Diário de Obra de hoje (${dayMonthOf(today)})`;
  const missing = works.filter(work => !work.sent).length;
  const label = (work: { workName: string; sent: boolean }) => `${work.workName.trim() || 'Obra'} ${work.sent ? 'enviado' : 'não enviado'}`;
  if (!works.length || missing === 0) return `${head}: tudo enviado`;
  if (works.length === 1) return `${head}: ${label(works[0])}`;
  if (missing === works.length) return `${head}: ${works.length} obras sem envio`;
  if (works.length <= SUBJECT_NAMED_WORKS) return `${head}: ${works.map(label).join(' · ')}`;
  return `${head}: ${missing} de ${works.length} obras sem envio`;
}
