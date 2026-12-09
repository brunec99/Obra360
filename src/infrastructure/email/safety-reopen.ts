import type { SafetyItem } from '../../domain/safety';
import { logRouteError } from '../log';
import { getServiceClient } from '../repositories/supabase/client';
import { listInspectors } from '../repositories/supabase/safety-repository';

/** Aviso aos TSTs quando um apontamento da vistoria de segurança (aba 3.1) é reaberto (09/12/2026, pedido da
 * equipe de SST: "Quando reabrir o apontamento incluir a justificativa da reabertura e comunicar ao TST via
 * email"). Vai para os TSTs que têm a obra (a mesma marcação e a mesma regra de acesso da aba e do aviso de não
 * conformidade do checklist), menos quem reabriu.
 *
 * O Obra 360 monta o e-mail inteiro (HTML e texto) e o Takt Hub só entrega, pelo modelo `obra360.html`, o mesmo do
 * relatório semanal e do embargo (`takt.email_enqueue`, payload `{ html, text }`; HTML começando por
 * `<!doctype html`, até 65000 caracteres, texto até 20000, assunto até 200 sem quebra de linha). Nada muda no Takt
 * Hub. O endereço vem do Supabase Auth; nenhum endereço nem texto do apontamento vai a log; o aviso nunca derruba
 * a reabertura, que já está gravada quando ele sai. */

export const SAFETY_REOPEN_KIND = 'obra360.seguranca_reaberta';
/** O modelo do Takt Hub que só entrega o e-mail já montado. */
export const SAFETY_REOPEN_TEMPLATE = 'obra360.html';
/** Teto do JSON `{ html, text }`: a mesma folga do relatório semanal e do embargo (a fila aceita 65536 bytes). */
export const SAFETY_REOPEN_BUDGET = 60_000;
const MAX_HTML = 65_000;
const MAX_TEXT = 20_000;
const MAX_SUBJECT = 200;

/** A chave identifica a reabertura (o apontamento e a contagem dela) e a pessoa: repetir o envio não duplica, e a
 * reabertura seguinte do mesmo apontamento avisa de novo. */
export const safetyReopenKey = (itemId: string, reopenCount: number, userId: string) =>
  `${SAFETY_REOPEN_KIND}:${itemId}:${reopenCount}:${userId}`;

export const safetyItemLink = (origin: string, workId: string, itemId: string) =>
  `${origin}/obras/${encodeURIComponent(workId)}/seguranca?apontamento=${encodeURIComponent(itemId)}`;

export interface SafetyReopenEmail {
  subject: string;
  html: string;
  text: string;
}

export interface SafetyReopenInput {
  /** O apontamento já reaberto: traz a justificativa, quando e quantas vezes. */
  item: SafetyItem;
  /** A finalização que a reabertura desfez (o registro de antes do comando). */
  previous: Pick<SafetyItem, 'correctedOn' | 'resolutionNote'> & { resolvedByName?: string };
  workName: string;
  /** Nome do tipo; vazio = sem tipo. */
  typeName: string;
  actorName: string;
  /** Primeiro nome de quem recebe, para a saudação. */
  firstName?: string;
  /** Nomes de todos que recebem, para a linha "Enviado para". */
  recipients: readonly string[];
  /** Endereço público do sistema (`publicOrigin`). */
  origin: string;
}

const OBRA360_FOOTER = 'Obra 360 · ATR Incorporadora — mensagem automática, não responda.';
const RULE =
  'Aviso automático da vistoria de segurança (aba 3.1): sai quando um apontamento finalizado é reaberto, com a justificativa de quem reabriu, para os TSTs da obra (menos quem reabriu).';
const HEAD = '#0a364d';
const MUTED = '#59738a';
const WARN = { fg: '#7a5200', bg: '#fff3d6', line: '#f0d48f' };
const SMALL = `font-size:12px;color:${MUTED}`;
const LAYOUT = 'role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"';
/** Limites de cada texto (os do cadastro, `SAFETY_LIMITS`), para um caso fora do normal não estourar o e-mail. */
const MAX = { name: 60, firstName: 40, work: 80, type: 80, location: 120, description: 1000, note: 1000, reason: 1000 };
const MAX_LISTED_RECIPIENTS = 40;

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
/** Uma linha só, cortada no limite. */
function clip(text: string | undefined, max: number): string {
  const value = (text ?? '').replace(/\s+/g, ' ').trim();
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}
/** Texto de várias linhas (descrição, justificativa): mantém as quebras, sem linhas em branco repetidas. */
function block(text: string | undefined, max: number): string {
  const value = (text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(line => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}
const htmlBlock = (text: string) => esc(text).replace(/\n/g, '<br>');
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
/** Só http(s) entra num `href`. */
const safeLink = (link: string) => (/^https?:\/\/\S+$/i.test(link) && link.length <= 600 ? link : undefined);
/** "09/12/2026" de AAAA-MM-DD. */
const dmy = (date: string | undefined) => (date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date.split('-').reverse().join('/') : '');
/** "09/12/2026 às 16:10", no horário de Brasília. */
function whenText(iso: string | undefined): string {
  if (!iso || Number.isNaN(Date.parse(iso))) return '';
  const parts = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? '';
  return `${get('day')}/${get('month')}/${get('year')} às ${get('hour')}:${get('minute')}`;
}
const bytes = (email: Pick<SafetyReopenEmail, 'html' | 'text'>) =>
  new TextEncoder().encode(JSON.stringify({ html: email.html, text: email.text })).length;
/** O e-mail cabe no modelo `obra360.html` e na fila? */
export const fitsReopenLimits = (email: SafetyReopenEmail) =>
  email.html.startsWith('<!doctype html') &&
  email.html.length <= MAX_HTML &&
  email.text.length <= MAX_TEXT &&
  email.subject.length <= MAX_SUBJECT &&
  !/[\r\n]/.test(email.subject) &&
  bytes(email) <= SAFETY_REOPEN_BUDGET;

/** Assunto, HTML e texto do aviso. Puro: os nomes, a obra e o endereço vêm de fora. */
export function safetyReopenEmail(input: SafetyReopenInput): SafetyReopenEmail {
  const { item, previous } = input;
  const work = clip(input.workName, MAX.work);
  const type = clip(input.typeName, MAX.type) || 'Sem tipo';
  const location = clip(item.location, MAX.location);
  const actor = clip(input.actorName, MAX.name) || 'Alguém';
  const firstName = clip(input.firstName, MAX.firstName);
  const reason = block(item.reopenReason, MAX.reason) || '—';
  const description = block(item.description, MAX.description);
  const note = block(previous.resolutionNote, MAX.note);
  const resolvedBy = clip(previous.resolvedByName, MAX.name);
  const count = item.reopenCount ?? 1;
  const link = safeLink(safetyItemLink(input.origin, item.workId, item.id));

  const subject = `Apontamento de segurança reaberto: ${type}${location ? ` (${location})` : ''}${work ? ` · ${work}` : ''}`
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, MAX_SUBJECT);
  const greeting = firstName ? `Olá, ${firstName}.` : 'Olá.';
  const lead = `${actor} reabriu um apontamento da vistoria de segurança${work ? ` da obra ${work}` : ''}. Ele volta para os abertos; a justificativa está abaixo.`;
  const facts: [string, string][] = [
    ['Obra', work || '—'],
    ['Tipo', type],
    ...(location ? [['Local', location] as [string, string]] : []),
    ['Risco', `${item.consequence} · ${item.probability}`],
    ['Apontado em', dmy(item.observedOn) || '—'],
    ...(previous.correctedOn
      ? [['Tinha sido finalizado', `${dmy(previous.correctedOn)}${resolvedBy ? ` por ${resolvedBy}` : ''}`] as [string, string]]
      : []),
    ['Reaberto', `${whenText(item.reopenedAt) || '—'} por ${actor}`],
    ...(count > 1 ? [['Reaberto ao todo', plural(count, 'vez', 'vezes')] as [string, string]] : []),
  ];
  const listed = input.recipients.slice(0, MAX_LISTED_RECIPIENTS).map(name => clip(name, MAX.name));
  const extra = input.recipients.length - listed.length;
  const sentTo = listed.length
    ? `Enviado para: ${listed.join(', ')}${extra > 0 ? ` e mais ${plural(extra, 'pessoa', 'pessoas')}` : ''}.`
    : '';

  const html: string[] = [
    `<p style="margin:0 0 12px">${esc(greeting)}</p>`,
    `<p style="margin:0 0 16px">${esc(lead)}</p>`,
    `<table ${LAYOUT} style="margin:0 0 16px"><tr><td style="padding:12px 14px;background:${WARN.bg};border:1px solid ${WARN.line};border-radius:10px;color:${WARN.fg}"><div style="font-size:11px;letter-spacing:.05em;text-transform:uppercase;font-weight:700">Justificativa da reabertura</div><div style="font-size:15px;margin-top:4px;color:#0d1f2b">${htmlBlock(reason)}</div></td></tr></table>`,
    `<table width="100%" cellspacing="0" cellpadding="5" border="0" style="border-collapse:collapse;font-size:14px;margin:0 0 4px">${facts
      .map(
        ([label, value]) =>
          `<tr valign="top" style="border-bottom:1px solid #eef2f5"><td style="padding-left:0;white-space:nowrap;width:1%;${SMALL}">${esc(label)}</td><td><b>${esc(value)}</b></td></tr>`,
      )
      .join('\n')}</table>`,
  ];
  if (description)
    html.push(`<p style="margin:16px 0 4px;${SMALL}">Apontamento</p>`, `<p style="margin:0;font-size:14px">${htmlBlock(description)}</p>`);
  if (note)
    html.push(
      `<p style="margin:14px 0 4px;${SMALL}">Como tinha sido corrigido</p>`,
      `<p style="margin:0;font-size:14px;color:${MUTED}">${htmlBlock(note)}</p>`,
    );
  if (link)
    html.push(
      `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:20px 0 0"><tr><td style="background:${HEAD};border-radius:10px"><a href="${esc(link)}" style="display:inline-block;padding:10px 18px;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600">Abrir o apontamento</a></td></tr></table>`,
    );
  if (sentTo) html.push(`<p style="margin:20px 0 0;font-size:13px;color:#0d1f2b">${esc(sentTo)}</p>`);
  html.push(`<p style="margin:8px 0 0;${SMALL}">${esc(RULE)}</p>`);

  const text: string[] = [
    greeting,
    '',
    lead,
    '',
    'JUSTIFICATIVA DA REABERTURA',
    reason,
    '',
    ...facts.map(([label, value]) => `${label}: ${value}`),
    '',
  ];
  if (description) text.push('APONTAMENTO', description, '');
  if (note) text.push('COMO TINHA SIDO CORRIGIDO', note, '');
  if (link) text.push(`Abrir o apontamento: ${link}`, '');
  if (sentTo) text.push(sentTo, '');
  text.push(RULE, '', OBRA360_FOOTER);

  return { subject, html: frameHtml(subject, html.join('\n')), text: text.join('\n') };
}

/** Moldura do Obra 360 (a mesma do embargo e do relatório semanal), com a listra em âmbar. */
function frameHtml(subject: string, body: string): string {
  return `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f7f9">
<table ${LAYOUT} style="background:#f4f7f9">
<tr><td align="center" style="padding:24px 12px">
<table ${LAYOUT} style="max-width:600px;background:#ffffff;border:1px solid #dde6ed;border-radius:16px;overflow:hidden;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#0d1f2b">
<tr><td style="background:${HEAD};padding:18px 24px;color:#ffffff;font-size:18px;font-weight:700">Obra 360<span style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#8cc6e4;font-weight:600">&nbsp;· Segurança do trabalho</span></td></tr>
<tr><td style="height:4px;background:#d97706;font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td style="padding:24px">
${body}
</td></tr>
</table>
<p style="margin:18px 0 0;font-family:Arial,sans-serif;font-size:11px;color:${MUTED}">${esc(OBRA360_FOOTER)}</p>
</td></tr>
</table>
</body>
</html>`;
}

// ─── Destinatários e fila ───────────────────────────────────────────────────────────────────────────

/** Os TSTs da obra que recebem: todos, menos quem reabriu. Puro. */
export function reopenRecipients<T extends { id: string }>(inspectors: readonly T[], actorId: string): T[] {
  return inspectors.filter(person => person.id !== actorId);
}

async function profileName(id: string | undefined): Promise<string | undefined> {
  if (!id) return undefined;
  const { data, error } = await getServiceClient().from('profiles').select('name').eq('id', id).maybeSingle();
  if (error) return undefined;
  return (data as { name?: string } | null)?.name || undefined;
}

async function enqueue(email: SafetyReopenEmail, key: string, recipientId: string): Promise<void> {
  const client = getServiceClient();
  const user = await client.auth.admin.getUserById(recipientId);
  const address = user.data?.user?.email;
  // Só o código: a mensagem do Auth ou do Postgres pode citar o endereço, e ele não vai a log.
  if (user.error || !address) throw new Error(`Destinatário sem e-mail no Supabase Auth (${user.error?.code ?? 'sem endereço'}).`);
  const { error } = await client.schema('takt').rpc('email_enqueue', {
    p_kind: SAFETY_REOPEN_TEMPLATE,
    p_to_email: address,
    p_subject: email.subject,
    p_idempotency_key: key,
    p_payload: { html: email.html, text: email.text },
    p_template: SAFETY_REOPEN_TEMPLATE,
    p_to_user_id: recipientId,
    p_available_at: null,
  });
  if (error) throw new Error(`Falha ao enfileirar e-mail (${error.code ?? 'sem código'}).`);
}

/** Avisa os TSTs da obra sobre a reabertura. Nunca lança: cada falha vira uma linha de log, sem endereço nem texto
 * do apontamento. Devolve quantos avisos entraram na fila. */
export async function notifySafetyReopen(input: {
  item: SafetyItem;
  previous: Pick<SafetyItem, 'correctedOn' | 'resolutionNote' | 'resolvedBy'>;
  workName: string;
  typeName: string;
  actorId: string;
  actorName: string;
  origin: string;
  route: string;
}): Promise<number> {
  const { item, route } = input;
  const context = { workId: item.workId, itemId: item.id };
  try {
    const recipients = reopenRecipients(await listInspectors(item.workId), input.actorId);
    if (!recipients.length) return 0;
    const resolvedByName = await profileName(input.previous.resolvedBy);
    const names = recipients.map(person => person.name);
    const results = await Promise.allSettled(
      recipients.map(person => {
        const email = safetyReopenEmail({
          item,
          previous: { ...input.previous, ...(resolvedByName ? { resolvedByName } : {}) },
          workName: input.workName,
          typeName: input.typeName,
          actorName: input.actorName,
          firstName: person.name.trim().split(/\s+/)[0],
          recipients: names,
          origin: input.origin,
        });
        if (!fitsReopenLimits(email)) throw new Error('E-mail fora dos limites da fila.');
        return enqueue(email, safetyReopenKey(item.id, item.reopenCount ?? 1, person.id), person.id);
      }),
    );
    results.forEach((result, at) => {
      if (result.status === 'rejected') logRouteError(`${route} (e-mail)`, result.reason, { ...context, toUserId: recipients[at].id });
    });
    return results.filter(result => result.status === 'fulfilled').length;
  } catch (error) {
    logRouteError(`${route} (e-mail)`, error, context);
    return 0;
  }
}
