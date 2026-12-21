import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DAILY_REMINDER_EMAIL_KIND,
  DAILY_REMINDER_LOOKBACK_DAYS,
  dailyReminderEmailKey,
  dailyReminderSubject,
  dayMonthOf,
  type DailyDayView,
  type DailyReminderSlot,
} from '../../domain/daily-reminder';
import type { LocalDate } from '../../domain/long-term-plan';
import { workPath } from '../../shared/format';
import {
  OUTBOUND_MAX_HTML as MAX_HTML,
  OUTBOUND_MAX_SUBJECT as MAX_SUBJECT,
  OUTBOUND_MAX_TEXT as MAX_TEXT,
  enqueueOutboundEmail,
} from './outbound-email';

/** E-mail "Lembrete do Diário de Obra" (20/12/2026, modelo aprovado pelo usuário, quadro dos e-mails de
 * https://claude.ai/artifact/Dae4xbLonZShWQb1pUBX2r). Quem é responsável pelo Diário de Obra (3.4) de uma obra, em
 * Configurações da obra, recebe às 10h e às 15h de Brasília, nos dias de trabalho da obra, um e-mail só com todas as
 * obras dela (regra 7): um cartão por obra com a situação do diário de HOJE (enviado, rascunho, recusado pelo Sienge,
 * não começado) e, embaixo, os dias de trabalho dos últimos 7 dias que ficaram sem envio, cada um com o link para o
 * diário daquele dia (regra 5). O e-mail sai sempre, enviado ou não, e o assunto diz o resultado (regra 6,
 * `dailyReminderSubject`).
 *
 * Mesmo desenho do aviso de empresa sem ligação (`sienge-unlinked-email.ts`): o Obra 360 monta o e-mail inteiro e o
 * grava na fila própria (`outbound_emails`, 0076, por `enqueueOutboundEmail`), com o tipo `obra360.diario_lembrete`;
 * quem entrega é o fluxo do n8n da ATR, pela caixa aplicativo@ ("ATR · Obra 360 (não responda)"). A chave leva o dia,
 * o horário e a pessoa (`dailyReminderEmailKey`): a fila recusa a segunda, mesmo com o servidor reiniciado. Os
 * horários saem no relógio de Brasília. O endereço vem do Supabase Auth; nenhum nome nem endereço vai a log. */

/** Teto do JSON `{ html, text }`, em bytes: o mesmo dos outros e-mails da fila. */
const BUDGET = 60_000;
/** Cartões e linhas de dias sem envio. Uma pessoa costuma ter 1 a 3 obras: os tetos só seguram o caso extremo. Se
 * ainda assim não couber (dezenas de obras com a mensagem do Sienge longa), o e-mail é refeito com os tetos seguintes;
 * o último cabe com qualquer nome e mensagem, porque cada texto já é cortado. */
const CAPS = [
  { works: 30, pending: 40 },
  { works: 20, pending: 25 },
  { works: 10, pending: 10 },
  { works: 5, pending: 5 },
] as const;
const TIME_ZONE = 'America/Sao_Paulo';

export interface DailyReminderEmail {
  subject: string;
  html: string;
  text: string;
}

/** Uma obra do e-mail: o diário de hoje e os dias de trabalho dos últimos 7 dias sem diário enviado (mais novo
 * primeiro, como `dailyPendingDays` devolve). */
export interface DailyReminderWork {
  workId: string;
  workName: string;
  /** A sigla da obra (`works.code`), vazia quando não há. */
  workCode: string;
  today: DailyDayView;
  pending: readonly DailyDayView[];
}

export interface DailyReminderEmailInput {
  /** Hoje, no dia de Brasília. */
  day: LocalDate;
  slot: DailyReminderSlot;
  /** Já em ordem (o agendador ordena pelo nome). */
  works: readonly DailyReminderWork[];
  siteOrigin: string | undefined;
  firstName?: string;
}

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function clip(text: string | undefined | null, max: number): string {
  const value = (text ?? '').replace(/\s+/g, ' ').trim();
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const safeLink = (link: string) => (/^https?:\/\/\S+$/i.test(link) && link.length <= 600 ? link : undefined);
const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
const bytes = (email: Pick<DailyReminderEmail, 'html' | 'text'>) =>
  new TextEncoder().encode(JSON.stringify({ html: email.html, text: email.text })).length;
export const fitsDailyReminderLimits = (email: DailyReminderEmail) =>
  email.html.startsWith('<!doctype html') &&
  email.html.length <= MAX_HTML &&
  email.text.length <= MAX_TEXT &&
  email.subject.length > 0 &&
  email.subject.length <= MAX_SUBJECT &&
  !/[\r\n]/.test(email.subject) &&
  bytes(email) <= BUDGET;

/** O Diário de Obra da obra aberto no dia (`?data=`, que a tela lê para abrir aquele diário). Só http(s). */
export const dailyReminderLink = (origin: string | undefined, workId: string, date: LocalDate) =>
  origin && /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? safeLink(`${origin.replace(/\/+$/, '')}${workPath(workId, 'diario')}?data=${date}`)
    : undefined;

// ─── Datas e horários ───────────────────────────────────────────────────────────

const WEEKDAY_LONG = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const WEEKDAY_SHORT = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const weekdayOf = (date: LocalDate) => new Date(`${date.slice(0, 10)}T12:00:00Z`).getUTCDay();
/** "segunda-feira, 21/12" (a frase de abertura) ou "sexta, 18/12" (a lista dos dias sem envio). */
const dayLabel = (date: LocalDate, long: boolean) => {
  const name = (long ? WEEKDAY_LONG : WEEKDAY_SHORT)[weekdayOf(date)];
  return name ? `${name}, ${dayMonthOf(date)}` : dayMonthOf(date);
};

const CLOCK = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
/** O dia e a hora de Brasília de um instante gravado; nulo quando não há ou não é data. */
function brasiliaAt(iso: string | null): { day: LocalDate; time: string } | null {
  if (!iso) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  const parts = Object.fromEntries(CLOCK.formatToParts(at).map(part => [part.type, part.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}
/** " às 09:12", ou " em 20/12 às 17:40" quando a gravação foi em outro dia que não o do diário. */
const whenText = (view: DailyDayView) => {
  const at = brasiliaAt(view.at);
  if (!at) return '';
  return at.day === view.date ? ` às ${at.time}` : ` em ${dayMonthOf(at.day)} às ${at.time}`;
};
const byText = (name: string) => {
  const who = clip(name, 60);
  return who ? ` por ${who}` : '';
};

// ─── Textos ─────────────────────────────────────────────────────────────────────

/** A linha da situação de um dia, como no modelo (regra 3):
 * - enviado: "Enviado às 14:22 por Pedro Lima · nº 612 no Sienge";
 * - rascunho: "Não enviado · rascunho salvo às 09:12 por Pedro Lima";
 * - recusado: "Não enviado · o Sienge recusou o envio às 14:50" (o motivo vai na linha de baixo);
 * - não começado: "Não começado".
 * Sem o nome de quem gravou, sai sem o "por". Puro. */
export function dailyStateLine(view: DailyDayView): string {
  switch (view.state) {
    case 'sent':
      return `Enviado${whenText(view)}${byText(view.by)}${view.siengeId ? ` · nº ${view.siengeId} no Sienge` : ''}`;
    case 'draft':
      return `Não enviado · rascunho salvo${whenText(view)}${byText(view.by)}`;
    case 'refused':
      return `Não enviado · o Sienge recusou o envio${whenText(view)}`;
    default:
      return 'Não começado';
  }
}

/** A frase depois do "Olá" (regra 6: o e-mail sai sempre e diz o resultado), como no modelo: sem envio em alguma obra
 * e nenhuma enviada, "ainda não foi enviado ao Sienge em 2 obras"; tudo enviado, "já foi enviado ao Sienge em todas as
 * suas obras"; parte enviada (o lembrete das 15h do modelo), "Situação do diário de hoje", e os cartões dizem qual. */
export function dailyReminderLead(day: LocalDate, works: readonly Pick<DailyReminderWork, 'today'>[]): string {
  const when = dayLabel(day, true);
  const missing = works.filter(work => work.today.state !== 'sent').length;
  if (missing === 0)
    return works.length === 1
      ? `O diário de hoje, ${when}, já foi enviado ao Sienge nesta obra.`
      : `O diário de hoje, ${when}, já foi enviado ao Sienge em todas as suas obras.`;
  if (missing === works.length)
    return works.length === 1
      ? `O diário de hoje, ${when}, ainda não foi enviado ao Sienge.`
      : `O diário de hoje, ${when}, ainda não foi enviado ao Sienge em ${works.length} obras.`;
  return `Situação do diário de hoje, ${when}.`;
}

export const DAILY_REMINDER_PENDING_TITLE = `Ficaram sem envio nos últimos ${DAILY_REMINDER_LOOKBACK_DAYS} dias`;
export const DAILY_REMINDER_RULE =
  'Você recebe este lembrete porque é responsável pelo Diário de Obra destas obras, em Configurações da obra. Ele sai às 10h e às 15h, nos dias de trabalho da obra.';
const FOOTER = 'Obra 360 · ATR Incorporadora — mensagem automática, não responda.';
const BUTTON_LABEL = 'Abrir o diário de hoje';

const HEAD = '#0a364d';
const MUTED = '#59738a';
const LINK = '#1a719f';
const LINE = '#dce6ee';
const PALETTE = {
  sent: { fg: '#046c4e', bg: '#f1faf5', line: '#b7e2cd' },
  warn: { fg: '#7a5200', bg: '#fffaf0', line: '#f0d48f' },
  refused: { fg: '#a3221a', bg: '#fff5f4', line: '#f3b8b2' },
} as const;
const paletteOf = (view: DailyDayView) =>
  view.state === 'sent' ? PALETTE.sent : view.state === 'refused' ? PALETTE.refused : PALETTE.warn;
const LAYOUT = 'role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"';

const workTitle = (work: Pick<DailyReminderWork, 'workName' | 'workCode'>) => {
  const name = clip(work.workName, 80) || 'Obra';
  const code = clip(work.workCode, 20);
  return code ? `${name} · ${code}` : name;
};
const reasonText = (view: DailyDayView) =>
  view.state === 'refused' && view.error ? `Motivo dado pelo Sienge: ${clip(view.error, 300)}` : '';

function render(input: DailyReminderEmailInput, cap: (typeof CAPS)[number]): DailyReminderEmail {
  const all = input.works;
  const works = all.slice(0, cap.works);
  const cutWorks = all.length - works.length;
  const subject = dailyReminderSubject(
    input.day,
    all.map(work => ({ workName: clip(work.workName, 80), sent: work.today.state === 'sent' })),
  )
    .replace(/[\r\n\t]+/g, ' ')
    .slice(0, MAX_SUBJECT);
  const greeting = input.firstName?.trim() ? `Olá, ${clip(input.firstName, 40)}.` : 'Olá.';
  const opening = `${greeting} ${dailyReminderLead(input.day, all)}`;
  const label = `Lembrete das ${input.slot}h`;

  const button = (link: string) =>
    `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:10px 0 0"><tr><td style="background:${LINK};border-radius:8px"><a href="${esc(link)}" style="display:inline-block;padding:10px 14px;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600">${BUTTON_LABEL}</a></td></tr></table>`;

  const html: string[] = [`<p style="margin:0 0 14px">${esc(opening)}</p>`];
  const text: string[] = [`Obra 360 · Diário de Obra · ${label}`, '', opening];
  for (const work of works) {
    const title = workTitle(work);
    const state = dailyStateLine(work.today);
    const reason = reasonText(work.today);
    const link = work.today.state === 'sent' ? undefined : dailyReminderLink(input.siteOrigin, work.workId, input.day);
    const color = paletteOf(work.today);
    html.push(
      `<table ${LAYOUT} style="margin:0 0 14px;border-collapse:separate"><tr><td style="padding:14px;background:${color.bg};border:1px solid ${color.line};border-radius:10px">` +
        `<p style="margin:0;font-weight:700">${esc(title)}</p>` +
        `<p style="margin:6px 0 0;color:${color.fg};font-weight:600">${esc(state)}</p>` +
        (reason ? `<p style="margin:6px 0 0;font-size:13px;color:#33475b">${esc(reason)}</p>` : '') +
        (link ? button(link) : '') +
        `</td></tr></table>`,
    );
    text.push('', title.toUpperCase(), state);
    if (reason) text.push(reason);
    if (link) text.push(`${BUTTON_LABEL}: ${link}`);
  }
  if (cutWorks > 0) {
    const more = `E mais ${plural(cutWorks, 'obra', 'obras')}: abra o Diário de Obra de cada uma.`;
    html.push(`<p style="margin:0 0 14px;font-size:13px;color:${MUTED}">${esc(more)}</p>`);
    text.push('', more);
  }

  // Os dias sem envio, obra por obra (na ordem dos cartões) e do mais novo para o mais antigo. Sem nenhum, a seção some.
  const pending = all.flatMap(work => work.pending.map(view => ({ work, view })));
  if (pending.length) {
    const shown = pending.slice(0, cap.pending);
    const cut = pending.length - shown.length;
    const lines = shown.map(({ work, view }) => ({
      line: `${clip(work.workName, 80) || 'Obra'} · ${dayLabel(view.date, false)} · ${lowerFirst(dailyStateLine(view))}`,
      link: dailyReminderLink(input.siteOrigin, work.workId, view.date),
    }));
    html.push(
      `<table ${LAYOUT} style="margin:0 0 14px"><tr><td style="border-top:1px solid ${LINE};padding-top:12px">` +
        `<p style="margin:0;font-weight:700">${esc(DAILY_REMINDER_PENDING_TITLE)}</p>` +
        lines
          .map(
            ({ line, link }) =>
              `<p style="margin:4px 0 0">${esc(line)}${link ? ` · <a href="${esc(link)}" style="color:${LINK}">abrir</a>` : ''}</p>`,
          )
          .join('') +
        (cut > 0
          ? `<p style="margin:4px 0 0;font-size:13px;color:${MUTED}">${esc(`E mais ${plural(cut, 'dia', 'dias')} sem envio: o Diário de Obra mostra todos.`)}</p>`
          : '') +
        `</td></tr></table>`,
    );
    text.push(
      '',
      DAILY_REMINDER_PENDING_TITLE.toUpperCase(),
      ...lines.map(({ line, link }) => `- ${line}${link ? ` · abrir: ${link}` : ''}`),
    );
    if (cut > 0) text.push(`E mais ${plural(cut, 'dia', 'dias')} sem envio: o Diário de Obra mostra todos.`);
  }

  html.push(`<p style="margin:0;font-size:12px;color:${MUTED}">${esc(DAILY_REMINDER_RULE)} ${esc(FOOTER)}</p>`);
  text.push('', DAILY_REMINDER_RULE, '', FOOTER);

  return { subject, html: frameHtml(subject, label, html.join('\n')), text: text.join('\n') };
}

/** Assunto, HTML e texto do lembrete de uma pessoa, com as obras dela. Puro. */
export function dailyReminderEmail(input: DailyReminderEmailInput): DailyReminderEmail {
  let email = render(input, CAPS[0]);
  for (const cap of CAPS.slice(1)) {
    if (fitsDailyReminderLimits(email)) break;
    email = render(input, cap);
  }
  return email;
}

function frameHtml(subject: string, label: string, body: string): string {
  return `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f7f9">
<table ${LAYOUT} style="background:#f4f7f9">
<tr><td align="center" style="padding:24px 12px">
<table ${LAYOUT} style="max-width:600px;background:#ffffff;border:1px solid ${LINE};border-radius:12px;overflow:hidden;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;color:#0d1f2b">
<tr><td style="background:${HEAD};padding:18px 20px;color:#ffffff"><p style="margin:0;font-size:12px;color:#c9d9e3">Obra 360 · Diário de Obra</p><p style="margin:4px 0 0;font-size:18px;font-weight:700;color:#ffffff">${esc(label)}</p></td></tr>
<tr><td style="padding:20px">
${body}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

// ─── Fila ───────────────────────────────────────────────────────────────────────

/** Põe o lembrete de uma pessoa na fila. `created: false` = a fila já tinha o lembrete desse dia e horário para ela
 * (chave repetida, por exemplo depois de o servidor reiniciar no meio da hora). O endereço é lido do Supabase Auth
 * dentro de `enqueueOutboundEmail`, e a falha sai só com o código. */
export async function enqueueDailyReminderEmail(
  client: SupabaseClient,
  email: DailyReminderEmail,
  day: LocalDate,
  slot: DailyReminderSlot,
  personId: string,
): Promise<{ created: boolean }> {
  return enqueueOutboundEmail(
    {
      kind: DAILY_REMINDER_EMAIL_KIND,
      toUserId: personId,
      subject: email.subject,
      html: email.html,
      text: email.text,
      idempotencyKey: dailyReminderEmailKey(day, slot, personId),
    },
    client,
  );
}
