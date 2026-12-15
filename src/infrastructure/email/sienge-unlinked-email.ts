import type { SupabaseClient } from '@supabase/supabase-js';
import type { SiengeDailyMode } from '../../domain/sienge-account';
import { SIENGE_UNLINKED_NOTICE_PERMISSION } from '../../domain/sienge-crew-match';
import { workPath } from '../../shared/format';

/** E-mail "Aviso de empresa sem ligação com o Sienge" (14/12/2026, regra 9 do modelo "sugerir, avisar e confirmar"):
 * quando a lista de presença de uma obra que envia o Diário de Obra (2.4) ao Sienge traz uma empresa (ou, na obra por
 * função, uma função) sem tipo de equipe (ou insumo) no Sienge, quem tem a permissão "Aviso de empresa sem ligação com o
 * Sienge" e a obra recebe um e-mail com as empresas novas, no máximo um por dia: o agendador
 * (`sienge-unlinked-scheduler.ts`) junta as empresas novas de todas as obras da pessoa num e-mail só, e a chave de
 * idempotência leva o dia de Brasília e a pessoa, então a própria fila do Takt Hub recusa um segundo no mesmo dia.
 *
 * Mesmo desenho do e-mail da lista de presença (`presence-email.ts`): o Obra 360 monta o e-mail inteiro e o Takt Hub só
 * entrega, pelo modelo `obra360.html` (payload `{ html, text }`); o tipo próprio `obra360.sienge-sem-ligacao` fica na
 * chave. O endereço vem do Supabase Auth; nenhum endereço nem nome vai a log. Caso que motivou: no Blentt, de 02 a
 * 14/12/2026, os diários foram ao Sienge com 18 a 25 pessoas a menos por dia. */

export const SIENGE_UNLINKED_EMAIL_KIND = 'obra360.sienge-sem-ligacao';
export const SIENGE_UNLINKED_EMAIL_TEMPLATE = 'obra360.html';
/** O rótulo da permissão na grade de acessos (`MODULES` em `application/module-access.ts`), repetido no rodapé. */
export const SIENGE_UNLINKED_NOTICE_LABEL = 'Aviso de empresa sem ligação com o Sienge';
const BUDGET = 60_000;
const MAX_HTML = 65_000;
const MAX_TEXT = 20_000;
const MAX_SUBJECT = 200;
const MAX_WORKS = 20;
const MAX_COMPANIES = 40;

/** Um e-mail por pessoa e por dia de Brasília: a fila recusa a mesma chave, mesmo depois de o servidor reiniciar. */
export const siengeUnlinkedEmailKey = (day: string, userId: string) => `${SIENGE_UNLINKED_EMAIL_KIND}:${day}:${userId}`;

export interface SiengeUnlinkedEmail {
  subject: string;
  html: string;
  text: string;
}

/** Uma obra do e-mail: as empresas novas (ainda não avisadas) e quantas já avisadas continuam sem ligação. */
export interface UnlinkedNoticeWork {
  workId: string;
  workName: string;
  /** `type`: empresas sem tipo de equipe; `resource`: funções sem insumo de mão de obra no orçamento da obra. */
  mode: SiengeDailyMode;
  /** O coringa válido da conta da obra (nome no Sienge), ou nulo sem coringa válido: a mão de obra não vai. */
  wildcard: string | null;
  companies: readonly { company: string; since: string; personDays: number }[];
  older: number;
}

export interface SiengeUnlinkedEmailInput {
  works: readonly UnlinkedNoticeWork[];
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
/** AAAA-MM-DD → DD/MM. */
const dayMonth = (day: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  return m ? `${m[3]}/${m[2]}` : day;
};
const bytes = (email: Pick<SiengeUnlinkedEmail, 'html' | 'text'>) =>
  new TextEncoder().encode(JSON.stringify({ html: email.html, text: email.text })).length;
export const fitsSiengeUnlinkedLimits = (email: SiengeUnlinkedEmail) =>
  email.html.startsWith('<!doctype html') &&
  email.html.length <= MAX_HTML &&
  email.text.length <= MAX_TEXT &&
  email.subject.length <= MAX_SUBJECT &&
  !/[\r\n]/.test(email.subject) &&
  bytes(email) <= BUDGET;

/** O Diário de Obra da obra, onde o administrador abre "Ligações com o Sienge". */
export const siengeUnlinkedLink = (origin: string | undefined, workId: string) =>
  origin ? safeLink(`${origin.replace(/\/+$/, '')}${workPath(workId, 'diario')}`) : undefined;

const HEAD = '#0a364d';
const MUTED = '#59738a';
const WARN = { fg: '#7a5200', bg: '#fff3d6', line: '#f0d48f', accent: '#e0a100' };
const SMALL = `font-size:12px;color:${MUTED}`;
const LAYOUT = 'role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"';
const FOOTER = 'Obra 360 · ATR Incorporadora — mensagem automática, não responda.';
export const SIENGE_UNLINKED_RULE = `Você recebe este aviso porque tem a permissão “${SIENGE_UNLINKED_NOTICE_LABEL}”. No máximo um por dia.`;

type Kind = 'type' | 'resource' | 'mixed';
const kindOf = (works: readonly Pick<UnlinkedNoticeWork, 'mode'>[]): Kind =>
  works.every(work => work.mode === 'resource') ? 'resource' : works.some(work => work.mode === 'resource') ? 'mixed' : 'type';
/** "empresa"/"empresas" ou "função"/"funções", com o número. */
const items = (count: number, kind: Kind) =>
  kind === 'resource'
    ? plural(count, 'função', 'funções')
    : kind === 'mixed'
      ? plural(count, 'empresa ou função', 'empresas e funções')
      : plural(count, 'empresa', 'empresas');

/** A frase de abertura: o que a lista trouxe, e para onde a mão de obra vai até alguém ligar. */
function leadText(works: readonly UnlinkedNoticeWork[], total: number): { lead: string; perWork: boolean } {
  const kind = kindOf(works);
  const one = total === 1;
  const what =
    kind === 'resource'
      ? one
        ? 'uma função que não tem insumo de mão de obra no orçamento da obra no Sienge'
        : 'funções que não têm insumo de mão de obra no orçamento da obra no Sienge'
      : kind === 'mixed'
        ? 'empresas e funções que não têm ligação com o Sienge (tipo de equipe ou insumo de mão de obra)'
        : one
          ? 'uma empresa que não tem tipo de equipe no Sienge'
          : 'empresas que não têm tipo de equipe no Sienge';
  const whose = one ? 'dela' : 'delas';
  const wildcards = new Set(works.map(work => work.wildcard));
  const perWork = wildcards.size > 1;
  const route = perWork
    ? `Até alguém ligar, a mão de obra ${whose} vai no coringa da conta, quando há um válido, ou não vai ao Sienge: veja em cada obra.`
    : works[0]?.wildcard
      ? `A mão de obra ${whose} vai no coringa ${clip(works[0].wildcard, 80)} até alguém ligar.`
      : `A mão de obra ${whose} não vai ao Sienge até alguém ligar.`;
  return { lead: `A lista de presença trouxe ${what}. ${route}`, perWork };
}

const wildcardLine = (wildcard: string | null) =>
  wildcard ? `Até alguém ligar: vai no coringa ${clip(wildcard, 80)}.` : 'Até alguém ligar: não vai ao Sienge.';

function whatToDo(works: readonly UnlinkedNoticeWork[]): string {
  const kind = kindOf(works);
  const parts = ['Um administrador liga em Diário de Obra → Ligações com o Sienge.'];
  if (kind !== 'resource') parts.push('Se a empresa não existe no Sienge, cadastre o tipo de equipe lá primeiro.');
  if (kind !== 'type') parts.push('Se a função não existe no orçamento da obra no Sienge, cadastre o insumo de mão de obra lá primeiro.');
  return parts.join(' ');
}

/** "E mais 2 empresas já avisadas continuam sem ligação." (regra 9: as antigas não voltam à lista, só ao número). */
const olderLine = (count: number, mode: SiengeDailyMode) => {
  if (count <= 0) return '';
  const fn = mode === 'resource';
  const what =
    count === 1
      ? fn
        ? '1 função já avisada continua'
        : '1 empresa já avisada continua'
      : `${count} ${fn ? 'funções já avisadas continuam' : 'empresas já avisadas continuam'}`;
  return `E mais ${what} sem ligação.`;
};

const companyLine = (company: UnlinkedNoticeWork['companies'][number]) =>
  `${clip(company.company, 80)} — na lista desde ${dayMonth(company.since)}, ${plural(company.personDays, 'pessoa·dia', 'pessoas·dia')}`;

/** Assunto, HTML e texto de uma pessoa, com as obras dela que têm empresa nova. Puro. */
export function siengeUnlinkedEmail(input: SiengeUnlinkedEmailInput): SiengeUnlinkedEmail {
  const all = input.works.filter(work => work.companies.length > 0);
  const works = all.slice(0, MAX_WORKS);
  const cutWorks = all.length - works.length;
  const total = all.reduce((sum, work) => sum + work.companies.length, 0);
  const kind = kindOf(all);
  const firstWork = clip(all[0]?.workName, 80) || 'Obra';
  const subject = (
    total === 1
      ? `${kind === 'resource' ? 'Função' : 'Empresa'} sem ligação com o Sienge: ${firstWork}`
      : all.length === 1
        ? `${items(total, kind)} sem ligação com o Sienge: ${firstWork}`
        : `${items(total, kind)} sem ligação com o Sienge`
  )
    .replace(/[\r\n]+/g, ' ')
    .slice(0, MAX_SUBJECT);
  const greeting = input.firstName ? `Olá, ${clip(input.firstName, 40)}.` : 'Olá.';
  const { lead, perWork } = leadText(all, total);
  const todo = whatToDo(all);
  const single = all.length === 1;
  const singleLink = single ? siengeUnlinkedLink(input.siteOrigin, all[0].workId) : undefined;

  const button = (link: string, label: string, top = 12) =>
    `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:${top}px 0 0"><tr><td style="background:${HEAD};border-radius:10px"><a href="${esc(link)}" style="display:inline-block;padding:10px 18px;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600">${esc(label)}</a></td></tr></table>`;

  const html: string[] = [`<p style="margin:0 0 12px">${esc(greeting)}</p>`, `<p style="margin:0 0 16px">${esc(lead)}</p>`];
  const text: string[] = [greeting, '', lead];
  for (const work of works) {
    const name = clip(work.workName, 80) || 'Obra';
    const shown = work.companies.slice(0, MAX_COMPANIES);
    const cut = work.companies.length - shown.length;
    const older = olderLine(work.older, work.mode);
    const link = single ? undefined : siengeUnlinkedLink(input.siteOrigin, work.workId);
    html.push(
      `<table ${LAYOUT} style="margin:16px 0 6px"><tr><td style="padding:10px 12px;background:${WARN.bg};border:1px solid ${WARN.line};border-radius:10px;color:${WARN.fg};font-size:15px;font-weight:700">${esc(
        name,
      )}<span style="font-weight:400"> · ${esc(items(work.companies.length, work.mode === 'resource' ? 'resource' : 'type'))} sem ligação</span></td></tr></table>`,
      `<ul style="margin:0;padding:0 0 0 20px;font-size:14px;line-height:1.6">${shown
        .map(company => `<li>${esc(companyLine(company))}</li>`)
        .join('')}</ul>`,
    );
    text.push('', name.toUpperCase(), ...shown.map(company => `- ${companyLine(company)}`));
    if (cut > 0) {
      const more = `E mais ${items(cut, work.mode === 'resource' ? 'resource' : 'type')} nova${cut === 1 ? '' : 's'}: o Diário de Obra mostra todas.`;
      html.push(`<p style="margin:6px 0 0;${SMALL}">${esc(more)}</p>`);
      text.push(more);
    }
    if (older) {
      html.push(`<p style="margin:6px 0 0;${SMALL}">${esc(older)}</p>`);
      text.push(older);
    }
    if (perWork) {
      html.push(`<p style="margin:6px 0 0;font-size:13px">${esc(wildcardLine(work.wildcard))}</p>`);
      text.push(wildcardLine(work.wildcard));
    }
    if (link) {
      html.push(button(link, `Abrir o Diário de Obra · ${name}`));
      text.push(`Abrir o Diário de Obra: ${link}`);
    }
  }
  if (cutWorks > 0) {
    const more = `E mais ${plural(cutWorks, 'obra', 'obras')} com empresa sem ligação: abra o Diário de Obra de cada uma.`;
    html.push(`<p style="margin:10px 0 0;${SMALL}">${esc(more)}</p>`);
    text.push('', more);
  }
  html.push(
    `<table ${LAYOUT} style="margin:22px 0 0"><tr><td style="padding:12px 14px;background:${WARN.bg};border:1px solid ${WARN.line};border-radius:10px;color:${WARN.fg};font-size:14px"><b>O que fazer:</b> ${esc(
      todo,
    )}</td></tr></table>`,
  );
  text.push('', 'O QUE FAZER', todo);
  if (singleLink) {
    html.push(button(singleLink, 'Abrir o Diário de Obra', 18));
    text.push('', `Abrir o Diário de Obra: ${singleLink}`);
  }
  html.push(`<p style="margin:20px 0 0;${SMALL}">${esc(SIENGE_UNLINKED_RULE)}</p>`);
  text.push('', SIENGE_UNLINKED_RULE, '', FOOTER);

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
<tr><td style="background:${HEAD};padding:18px 24px;color:#ffffff;font-size:18px;font-weight:700">Obra 360<span style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#8cc6e4;font-weight:600">&nbsp;· Diário de Obra</span></td></tr>
<tr><td style="height:4px;background:${WARN.accent};font-size:0;line-height:0">&nbsp;</td></tr>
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

export interface UnlinkedRecipient {
  id: string;
  name: string;
  workIds: readonly string[];
}

/** Quem tem a permissão "Aviso de empresa sem ligação com o Sienge", com as obras liberadas (o recorte por obra é do
 * agendador). O admin não a tem só por ser admin: é uma lista de quem recebe (`notice` na grade). */
export async function loadUnlinkedRecipients(client: SupabaseClient): Promise<UnlinkedRecipient[]> {
  const { data, error } = await client
    .from('profiles')
    .select('id, name, work_ids')
    .contains('module_access', [SIENGE_UNLINKED_NOTICE_PERMISSION]);
  if (error) throw new Error(`Falha ao ler quem recebe o aviso de empresa sem ligação (${error.code ?? 'sem código'}).`);
  return ((data ?? []) as { id: string; name: string | null; work_ids: string[] | null }[])
    .map(row => ({ id: row.id, name: row.name ?? '', workIds: Array.isArray(row.work_ids) ? row.work_ids : [] }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.id.localeCompare(b.id));
}

/** Põe o e-mail do dia de uma pessoa na fila. `created: false` = a fila já tinha o e-mail desse dia para ela (chave
 * repetida). Lança só com o código: a mensagem do Postgres ou do Auth pode citar o endereço, e ele não vai a log. */
export async function enqueueSiengeUnlinkedEmail(
  client: SupabaseClient,
  email: SiengeUnlinkedEmail,
  day: string,
  recipientId: string,
): Promise<{ created: boolean }> {
  const user = await client.auth.admin.getUserById(recipientId);
  const address = user.data?.user?.email;
  if (user.error || !address) throw new Error(`Destinatário sem e-mail no Supabase Auth (${user.error?.code ?? 'sem endereço'}).`);
  const { data, error } = await client.schema('takt').rpc('email_enqueue', {
    p_kind: SIENGE_UNLINKED_EMAIL_TEMPLATE,
    p_to_email: address,
    p_subject: email.subject,
    p_idempotency_key: siengeUnlinkedEmailKey(day, recipientId),
    p_payload: { html: email.html, text: email.text },
    p_template: SIENGE_UNLINKED_EMAIL_TEMPLATE,
    p_to_user_id: recipientId,
    p_available_at: null,
  });
  if (error) throw new Error(`Falha ao enfileirar e-mail (${error.code ?? 'sem código'}).`);
  const row = (Array.isArray(data) ? data[0] : data) as { created?: boolean } | null | undefined;
  return { created: row?.created === true };
}
