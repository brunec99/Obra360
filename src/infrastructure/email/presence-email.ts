import type { SupabaseClient } from '@supabase/supabase-js';
import {
  MARK_EMOJI,
  MARK_LABEL,
  PRESENCE_NOTICE_PERMISSION,
  SHIFT_LABEL,
  brDate,
  brasiliaTime,
  type PresenceFlag,
  type PresenceShift,
  type PresenceTotals,
} from '../../domain/presence';
import { workPath } from '../../shared/format';
import { logRouteError } from '../log';
import { getServiceClient } from '../repositories/supabase/client';
import {
  OUTBOUND_MAX_HTML as MAX_HTML,
  OUTBOUND_MAX_SUBJECT as MAX_SUBJECT,
  OUTBOUND_MAX_TEXT as MAX_TEXT,
  enqueueOutboundEmail,
} from './outbound-email';

/** E-mail da lista de presença (03/12/2026, decisão B): sai só quando alguém que não está liberado aparece como liberado.
 * - `tela`: o almoxarife trocou a marca à mão (❌/🟡 → ✅/⭕) e copiou a lista.
 * - `grupo`: a VM viu a lista no grupo da obra e o texto diz liberado para quem não está (mexido no WhatsApp, pessoa a
 *   mais ou lista sem passar pelo módulo).
 * Vai para quem tem a obra e a permissão "Aviso da lista de presença" (a responsável de SST, o engenheiro da obra e o
 * Bruno, marcados na grade de acessos) e para o almoxarife que montou a lista, quando se sabe quem é. A fila de e-mail
 * não tem cópia: cada pessoa recebe uma linha, e o corpo diz para quem mais foi. Mesma entrega e mesmas regras do
 * e-mail de embargo: o Obra 360 monta o e-mail inteiro e o grava na fila própria (`outbound_emails`, por
 * `enqueueOutboundEmail`); quem entrega é o fluxo do n8n da ATR, pela caixa aplicativo@atrincorporadora.com.br
 * ("ATR · Obra 360 (não responda)"; até a V1.37.2 (16/12/2026), o Takt Hub, com o modelo `obra360.html`; detalhes em
 * `docs/email.md`). Endereço do Supabase Auth, nenhum endereço nem nome de funcionário em log, e o aviso nunca derruba
 * a gravação. */

export const PRESENCE_EMAIL_KIND = 'obra360.presenca';
/** Teto do JSON `{ html, text }`, em bytes: o mesmo do e-mail de embargo e do relatório semanal. */
const BUDGET = 60_000;
const MAX_FLAGS = 80;
const MAX_BLOCKED = 40;

export const presenceEmailKey = (sourceId: string, userId: string) => `${PRESENCE_EMAIL_KIND}:${sourceId}:${userId}`;

export interface PresenceEmail {
  subject: string;
  html: string;
  text: string;
}

export interface PresenceEmailInput {
  origin: 'tela' | 'grupo';
  workName: string;
  workId: string;
  day: string;
  shift: PresenceShift | null;
  /** Quem montou a lista (tela) ou quem postou no grupo (nome do WhatsApp). */
  authorName: string;
  /** Hora da cópia (tela) ou da postagem (grupo), ISO. */
  at: string;
  /** Grupo: veio com o código do Obra 360? */
  withCode?: boolean;
  flags: readonly PresenceFlag[];
  totals: PresenceTotals | null;
  blocked: readonly { name: string; company: string; reason: string }[];
  siteOrigin: string | undefined;
  recipients: readonly string[];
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
const bytes = (email: Pick<PresenceEmail, 'html' | 'text'>) =>
  new TextEncoder().encode(JSON.stringify({ html: email.html, text: email.text })).length;
export const fitsPresenceLimits = (email: PresenceEmail) =>
  email.html.startsWith('<!doctype html') &&
  email.html.length <= MAX_HTML &&
  email.text.length <= MAX_TEXT &&
  email.subject.length <= MAX_SUBJECT &&
  !/[\r\n]/.test(email.subject) &&
  bytes(email) <= BUDGET;

const HEAD = '#0a364d';
const MUTED = '#59738a';
const BAD = { fg: '#9c2525', bg: '#fde9e9', line: '#f2bcbc' };
const WARN = { fg: '#7a5200', bg: '#fff3d6', line: '#f0d48f' };
const SMALL = `font-size:12px;color:${MUTED}`;
const LAYOUT = 'role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"';
const FOOTER = 'Obra 360 · ATR Incorporadora — mensagem automática, não responda.';
const RULE =
  'Aviso automático da lista de presença (Histograma 2.2): sai só quando alguém que não está liberado no portal de documentação aparece como liberado, pela marca trocada à mão na tela ou pelo texto da lista no grupo da obra.';

const markText = (mark: PresenceFlag['expectedMark']) => (mark ? `${MARK_EMOJI[mark]} ${MARK_LABEL[mark]}` : 'não achado no portal');
const listLabel = (input: Pick<PresenceEmailInput, 'day' | 'shift'>) =>
  `${brDate(input.day)}${input.shift ? ` (${SHIFT_LABEL[input.shift].toLowerCase()})` : ''}`;

/** Assunto, HTML e texto de uma pessoa. Puro. */
export function presenceEmail(input: PresenceEmailInput): PresenceEmail {
  const work = clip(input.workName, 80) || 'Obra';
  const flags = input.flags.slice(0, MAX_FLAGS);
  const cutFlags = input.flags.length - flags.length;
  const count = input.flags.length;
  const who = clip(input.authorName, 60) || (input.origin === 'tela' ? 'O almoxarife' : 'Alguém');
  const time = input.at ? brasiliaTime(input.at) : '';
  const subject = (
    input.origin === 'tela'
      ? `${work} · lista de ${listLabel(input)} com ${plural(count, 'pessoa não liberada marcada', 'pessoas não liberadas marcadas')} como liberada à mão`
      : `${work} · lista do grupo em ${listLabel(input)} com ${plural(count, 'pessoa', 'pessoas')} a conferir`
  )
    .replace(/[\r\n]+/g, ' ')
    .slice(0, MAX_SUBJECT);
  const greeting = input.firstName ? `Olá, ${clip(input.firstName, 40)}.` : 'Olá.';
  const lead =
    input.origin === 'tela'
      ? `${who} copiou a lista de presença da ${work} às ${time} com ${plural(count, 'pessoa', 'pessoas')} que o portal de documentação não libera, marcadas como liberadas à mão. O motivo escrito por ele está na tabela.`
      : `${who} postou a lista de presença no grupo da ${work} às ${time}${
          input.withCode ? '' : ', sem passar pelo módulo do Obra 360 (sem o código no rodapé)'
        }. Na conferência com o portal de documentação, ${plural(count, 'pessoa aparece', 'pessoas aparecem')} como liberada${count === 1 ? '' : 's'} sem estar, ou não foi achada pelo nome.`;
  const link = input.siteOrigin
    ? safeLink(`${input.siteOrigin.replace(/\/$/, '')}${workPath(input.workId, 'histograma')}?dia=${encodeURIComponent(input.day)}`)
    : undefined;
  const sentTo = input.recipients.length
    ? `Enviado para: ${input.recipients
        .slice(0, 30)
        .map(name => clip(name, 60))
        .join(', ')}.`
    : '';
  const totals = input.totals
    ? `${input.totals.present} presentes · ✅ ${input.totals.liberado} · ⭕ ${input.totals.ressalva} · ❌ ${input.totals.bloqueado} · 🟡 ${input.totals.falta_integracao}`
    : '';
  const blocked = input.blocked.slice(0, MAX_BLOCKED);
  const moreBlocked = input.blocked.length - blocked.length;
  const blockedText = blocked.map(
    person => `${clip(person.name, 60)} (${clip(person.company, 40)}${person.reason ? `, ${clip(person.reason, 120)}` : ''})`,
  );

  const rowHtml = (flag: PresenceFlag) =>
    `<tr valign="top" style="border-bottom:1px solid #eef2f5"><td style="padding-left:0"><b>${esc(clip(flag.name, 60))}</b><br><span style="${SMALL}">${esc(
      [clip(flag.company, 40), clip(flag.role, 40)].filter(Boolean).join(' · '),
    )}</span></td><td>${esc(markText(flag.expectedMark))}${flag.expectedReason ? `<br><span style="${SMALL}">${esc(clip(flag.expectedReason, 160))}</span>` : ''}</td><td>${esc(
      MARK_EMOJI[flag.shownMark],
    )}${flag.origin === 'tela' ? ' ✋' : ''}</td><td>${esc(flag.origin === 'tela' ? `“${clip(flag.note, 200)}”` : clip(flag.note, 200))}</td></tr>`;

  const html: string[] = [
    `<p style="margin:0 0 12px">${esc(greeting)}</p>`,
    `<p style="margin:0 0 16px">${esc(lead)}</p>`,
    `<table ${LAYOUT} style="margin:0 0 6px"><tr><td style="padding:10px 12px;background:${BAD.bg};border:1px solid ${BAD.line};border-radius:10px;color:${BAD.fg};font-size:15px;font-weight:700">${esc(
      input.origin === 'tela' ? 'Trocado à mão' : 'A conferir',
    )}</td></tr></table>`,
    `<table width="100%" cellspacing="0" cellpadding="6" border="0" style="border-collapse:collapse;font-size:13px;line-height:1.4"><tr style="${SMALL}"><td style="padding-left:0">Pessoa</td><td>No portal</td><td>Na lista</td><td>${
      input.origin === 'tela' ? 'Motivo escrito' : 'Observação'
    }</td></tr>${flags.map(rowHtml).join('\n')}</table>`,
  ];
  if (cutFlags > 0)
    html.push(`<p style="margin:8px 0 0;${SMALL}">${esc(`E mais ${plural(cutFlags, 'pessoa', 'pessoas')}: a tela tem todas.`)}</p>`);
  if (totals || blocked.length) {
    html.push(`<p style="margin:20px 0 6px;font-weight:700">A lista inteira, conferida no portal</p>`);
    if (totals) html.push(`<p style="margin:0 0 6px">${esc(totals)}</p>`);
    if (blocked.length)
      html.push(
        `<p style="margin:0">${esc(`Bloqueados: ${blockedText.join('; ')}${moreBlocked > 0 ? ` e mais ${moreBlocked}` : ''}.`)}</p>`,
      );
  }
  html.push(
    `<table ${LAYOUT} style="margin:22px 0 0"><tr><td style="padding:12px 14px;background:${WARN.bg};border:1px solid ${WARN.line};border-radius:10px;color:${WARN.fg};font-size:14px"><b>O que fazer:</b> conferir no portal; quem estiver ❌ fica no refeitório até a documentação ser aprovada.</td></tr></table>`,
  );
  if (link)
    html.push(
      `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:18px 0 0"><tr><td style="background:${HEAD};border-radius:10px"><a href="${esc(link)}" style="display:inline-block;padding:10px 18px;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600">Abrir a lista de presença</a></td></tr></table>`,
    );
  if (sentTo) html.push(`<p style="margin:20px 0 0;font-size:13px;color:#0d1f2b">${esc(sentTo)}</p>`);
  html.push(`<p style="margin:8px 0 0;${SMALL}">${esc(RULE)}</p>`);

  const text: string[] = [greeting, '', lead, '', input.origin === 'tela' ? 'TROCADO À MÃO' : 'A CONFERIR'];
  for (const flag of flags)
    text.push(
      `- ${clip(flag.name, 60)} (${[clip(flag.company, 40), clip(flag.role, 40)].filter(Boolean).join(' · ')}): portal ${markText(flag.expectedMark)}${
        flag.expectedReason ? `, ${clip(flag.expectedReason, 160)}` : ''
      }; na lista ${MARK_EMOJI[flag.shownMark]}${flag.origin === 'tela' ? ' ✋' : ''}${flag.note ? `; ${flag.origin === 'tela' ? `motivo: “${clip(flag.note, 200)}”` : clip(flag.note, 200)}` : ''}`,
    );
  if (cutFlags > 0) text.push(`E mais ${plural(cutFlags, 'pessoa', 'pessoas')}: a tela tem todas.`);
  if (totals || blocked.length) {
    text.push('', 'A LISTA INTEIRA, CONFERIDA NO PORTAL');
    if (totals) text.push(totals);
    if (blocked.length) text.push(`Bloqueados: ${blockedText.join('; ')}${moreBlocked > 0 ? ` e mais ${moreBlocked}` : ''}.`);
  }
  text.push('', 'O QUE FAZER', 'Conferir no portal; quem estiver ❌ fica no refeitório até a documentação ser aprovada.', '');
  if (link) text.push(`Abrir a lista de presença: ${link}`, '');
  if (sentTo) text.push(sentTo, '');
  text.push(RULE, '', FOOTER);

  return { subject, html: frameHtml(subject, html.join('\n')), text: text.join('\n') };
}

function frameHtml(subject: string, body: string): string {
  return `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f7f9">
<table ${LAYOUT} style="background:#f4f7f9">
<tr><td align="center" style="padding:24px 12px">
<table ${LAYOUT} style="max-width:600px;background:#ffffff;border:1px solid #dde6ed;border-radius:16px;overflow:hidden;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#0d1f2b">
<tr><td style="background:${HEAD};padding:18px 24px;color:#ffffff;font-size:18px;font-weight:700">Obra 360<span style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#8cc6e4;font-weight:600">&nbsp;· Lista de presença</span></td></tr>
<tr><td style="height:4px;background:${BAD.fg};font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td style="padding:24px">
${body}
</td></tr>
</table>
<p style="margin:18px 0 0;font-family:Arial,sans-serif;font-size:11px;color:${MUTED}">${esc(FOOTER)}</p>
</td></tr>
</table>
</body>
</html>`;
}

// ─── Destinatários e fila ───────────────────────────────────────────────────────

/** Quem tem a obra e a permissão "Aviso da lista de presença", mais o almoxarife que montou (se houver), sem repetir. */
export async function loadPresenceRecipients(
  client: SupabaseClient,
  workId: string,
  authorId: string | null,
): Promise<{ id: string; name: string }[]> {
  const { data, error } = await client
    .from('profiles')
    .select('id, name')
    .contains('module_access', [PRESENCE_NOTICE_PERMISSION])
    .contains('work_ids', [workId]);
  if (error) throw new Error(`Falha ao ler quem recebe o aviso da lista de presença (${error.code ?? 'sem código'}).`);
  const people = new Map(
    ((data ?? []) as { id: string; name: string | null }[]).map(row => [row.id, { id: row.id, name: row.name ?? '' }]),
  );
  if (authorId && !people.has(authorId)) {
    const author = await client.from('profiles').select('id, name').eq('id', authorId).maybeSingle();
    if (!author.error && author.data) people.set(authorId, { id: authorId, name: (author.data as { name: string | null }).name ?? '' });
  }
  return [...people.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

/** Grava o e-mail de uma pessoa na fila. O endereço é lido do Supabase Auth dentro de `enqueueOutboundEmail`, e a
 * falha sai só com o código (a mensagem do Auth ou do Postgres pode citar o endereço). */
async function enqueue(client: SupabaseClient, email: PresenceEmail, sourceId: string, recipientId: string): Promise<void> {
  await enqueueOutboundEmail(
    {
      kind: PRESENCE_EMAIL_KIND,
      toUserId: recipientId,
      subject: email.subject,
      html: email.html,
      text: email.text,
      idempotencyKey: presenceEmailKey(sourceId, recipientId),
    },
    client,
  );
}

/** Põe na fila um e-mail por pessoa. `sourceId` (a cópia ou a postagem) com a pessoa forma a chave de idempotência.
 * Nunca lança: cada falha vira uma linha de log, sem endereço nem nome de funcionário. Devolve quantos entraram. */
export async function notifyPresence(
  input: Omit<PresenceEmailInput, 'recipients' | 'firstName'> & { sourceId: string; authorId: string | null; route: string },
): Promise<number> {
  const route = `${input.route} (e-mail da lista de presença)`;
  if (!input.flags.length) return 0;
  try {
    const client = getServiceClient();
    const recipients = await loadPresenceRecipients(client, input.workId, input.authorId);
    const names = recipients.map(person => person.name).filter(Boolean);
    const results = await Promise.allSettled(
      recipients.map(async person => {
        const email = presenceEmail({ ...input, recipients: names, firstName: person.name.trim().split(/\s+/)[0] });
        if (!fitsPresenceLimits(email)) throw new Error('E-mail da lista de presença fora do limite da fila.');
        await enqueue(client, email, input.sourceId, person.id);
      }),
    );
    results.forEach((result, at) => {
      if (result.status === 'rejected')
        logRouteError(route, result.reason, { workId: input.workId, sourceId: input.sourceId, toUserId: recipients[at].id });
    });
    return results.filter(result => result.status === 'fulfilled').length;
  } catch (error) {
    logRouteError(route, error, { workId: input.workId, sourceId: input.sourceId });
    return 0;
  }
}
