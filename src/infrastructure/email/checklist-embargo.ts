import type { SupabaseClient } from '@supabase/supabase-js';
import { CHECKLIST_EMBARGO_PERMISSION, EMBARGO_STREAK, embargoTrigger, type ChecklistNcStreak } from '../../domain/checklist-streak';
import {
  FREQUENCY_LABEL,
  formatChecklistDay,
  operatorLabel,
  type ChecklistEquipment,
  type ChecklistRun,
} from '../../domain/equipment-checklist';
import { logRouteError } from '../log';
import { getServiceClient } from '../repositories/supabase/client';
import { listInspectors } from '../repositories/supabase/safety-repository';
import { checklistLink } from './checklist-nc';
import {
  OUTBOUND_MAX_HTML as MAX_HTML,
  OUTBOUND_MAX_SUBJECT as MAX_SUBJECT,
  OUTBOUND_MAX_TEXT as MAX_TEXT,
  enqueueOutboundEmail,
} from './outbound-email';

/** E-mail de embargo do equipamento (01/12/2026, pedido da responsável de SST: "quando a NC for citada pela
 * terceira vez consecutiva considerar um email com copia para o TST e engenheiro sobre a correção do item e
 * embargo do equipamento"). Sai quando uma inspeção NOVA (pelo QR ou pela tela) leva um item à 3ª não
 * conformidade seguida no mesmo equipamento, checklist e local (`embargoTrigger`, `domain/checklist-streak.ts`).
 * Vai para os TSTs da obra e para os engenheiros com a permissão "Aviso de embargo"
 * (`CHECKLIST_EMBARGO_PERMISSION`), sem tirar ninguém (nem quem registrou). A fila de e-mail não tem cópia:
 * cada pessoa recebe uma linha, e o corpo diz para quem mais foi ("Enviado para"), no papel da cópia.
 *
 * O Obra 360 monta o e-mail inteiro (HTML e texto) e o grava na fila própria (`outbound_emails`, migração 0076,
 * por `enqueueOutboundEmail`); quem entrega é o fluxo do n8n da ATR, pela caixa aplicativo@atrincorporadora.com.br
 * ("ATR · Obra 360 (não responda)"). Até a V1.37.2 (16/12/2026) saía pela fila do Takt Hub, com o modelo `obra360.html`.
 * Detalhes em `docs/email.md`. A fila aceita até 65000 caracteres de HTML começando por `<!doctype html`, 20000 de
 * texto e assunto de até 200 sem quebra de linha. Mesmas regras do aviso de não conformidade (`checklist-nc.ts`): o
 * endereço vem do Supabase Auth, nenhum endereço nem texto da inspeção vai a log, e o aviso nunca derruba a
 * gravação. */

export const CHECKLIST_EMBARGO_KIND = 'obra360.checklist_embargo';
/** Teto do JSON `{ html, text }`, em bytes: o mesmo do relatório semanal. Vem da fila do Takt Hub (65536 bytes por
 * e-mail) e continua na fila própria, por segurança: o e-mail fica bem abaixo do corte do Gmail (~102 KB). */
export const CHECKLIST_EMBARGO_BUDGET = 60_000;

/** A chave identifica a inspeção e a pessoa: repetir o envio não duplica o e-mail. */
export const checklistEmbargoKey = (runId: string, userId: string) => `${CHECKLIST_EMBARGO_KIND}:${runId}:${userId}`;

export interface ChecklistEmbargoRecipient {
  id: string;
  name: string;
  /** TST com a obra (a mesma marcação da aba de segurança). */
  tst: boolean;
  /** Tem a permissão "Aviso de embargo" e a obra. */
  engineer: boolean;
}
export interface ChecklistEmbargoEmail {
  subject: string;
  html: string;
  text: string;
}

/** Junta os TSTs e os engenheiros sem repetir quem é os dois, em ordem de nome. Puro. */
export function mergeEmbargoRecipients(
  tsts: readonly { id: string; name: string }[],
  engineers: readonly { id: string; name: string }[],
): ChecklistEmbargoRecipient[] {
  const byId = new Map<string, ChecklistEmbargoRecipient>();
  for (const person of tsts) byId.set(person.id, { id: person.id, name: person.name, tst: true, engineer: false });
  for (const person of engineers) {
    const known = byId.get(person.id);
    if (known) known.engineer = true;
    else byId.set(person.id, { id: person.id, name: person.name, tst: false, engineer: true });
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

/** "Ana Lima (TST)", "Caio Reis (engenheiro)", "Bia Souza (TST e engenheiro)". */
export const embargoRecipientLabel = (person: Pick<ChecklistEmbargoRecipient, 'name' | 'tst' | 'engineer'>) =>
  `${clip(person.name, MAX.name) || 'Sem nome'} (${person.tst && person.engineer ? 'TST e engenheiro' : person.tst ? 'TST' : 'engenheiro'})`;

// ─── Montagem (pura) ────────────────────────────────────────────────────────────────────────────────

/** Rodapé padrão dos e-mails do Obra 360 (o mesmo `RODAPE_OBRA360` dos modelos do Takt Hub, que entregava até
 * a V1.37.2, de 16/12/2026). */
const OBRA360_FOOTER = 'Obra 360 · ATR Incorporadora — mensagem automática, não responda.';
const INSTRUCTION =
  'Corrigir o item e manter o equipamento embargado até a correção. O equipamento volta a ser liberado com uma inspeção sem essa não conformidade.';
const RULE = `Aviso automático do checklist de equipamentos (aba 3.2): sai quando um item é apontado como não conforme em ${EMBARGO_STREAK} inspeções seguidas do mesmo equipamento, checklist e local. A tratativa do TST sozinha não libera o equipamento.`;

const HEAD = '#0a364d';
const MUTED = '#59738a';
const BAD = { fg: '#9c2525', bg: '#fde9e9', line: '#f2bcbc' };
const WARN = { fg: '#7a5200', bg: '#fff3d6', line: '#f0d48f' };
const SMALL = `font-size:12px;color:${MUTED}`;
const LAYOUT = 'role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"';

/** Limites de cada texto (os mesmos do cadastro e da inspeção, `CHECKLIST_LIMITS`), para um caso fora do normal não
 * estourar o e-mail. */
const MAX = {
  name: 60,
  firstName: 40,
  work: 80,
  equipment: 80,
  model: 80,
  location: 60,
  item: 200,
  note: 300,
  treatment: 300,
  operator: 170,
};
const MAX_LISTED_RECIPIENTS = 40;

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function clip(text: string | undefined, max: number): string {
  const value = (text ?? '').replace(/\s+/g, ' ').trim();
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
/** Só http(s) entra num `href`. */
const safeLink = (link: string) => (/^https?:\/\/\S+$/i.test(link) && link.length <= 600 ? link : undefined);
const bytes = (email: Pick<ChecklistEmbargoEmail, 'html' | 'text'>) =>
  new TextEncoder().encode(JSON.stringify({ html: email.html, text: email.text })).length;
/** O e-mail cabe na fila (`outbound_emails`) e no teto? */
export const fitsEmbargoLimits = (email: ChecklistEmbargoEmail) =>
  email.html.startsWith('<!doctype html') &&
  email.html.length <= MAX_HTML &&
  email.text.length <= MAX_TEXT &&
  email.subject.length <= MAX_SUBJECT &&
  !/[\r\n]/.test(email.subject) &&
  bytes(email) <= CHECKLIST_EMBARGO_BUDGET;

export interface ChecklistEmbargoInput {
  /** A inspeção nova que levou os itens à 3ª não conformidade seguida. */
  run: ChecklistRun;
  /** Os itens (`embargoTrigger`), cada um com as inspeções da sequência. */
  items: readonly ChecklistNcStreak[];
  workName: string;
  equipment: Pick<ChecklistEquipment, 'name'>;
  origin: string;
  /** Todos que recebem: vão na linha "Enviado para". */
  recipients: readonly Pick<ChecklistEmbargoRecipient, 'name' | 'tst' | 'engineer'>[];
  /** O primeiro nome de quem recebe esta cópia. */
  firstName?: string;
}

/** Uma inspeção da sequência, já recortada para o e-mail. */
interface Occurrence {
  day: string;
  operator: string;
  note: string;
  treatment: string;
  treatedBy: string;
}
interface Item {
  text: string;
  occurrences: Occurrence[];
}

function occurrencesOf(streak: ChecklistNcStreak): Occurrence[] {
  return streak.history.map(run => {
    const answer = run.answers.find(a => a.itemId === streak.itemId && a.answer === 'nc');
    return {
      day: formatChecklistDay(run.doneOn),
      operator: clip(operatorLabel(run), MAX.operator),
      note: clip(answer?.note, MAX.note),
      treatment: clip(answer?.treatment?.text, MAX.treatment),
      treatedBy: clip(answer?.treatment?.byName, MAX.name),
    };
  });
}

/** Assunto, HTML e texto do e-mail de embargo de uma pessoa. `null` quando nenhum item chegou à sequência. Se
 * o e-mail não couber no teto, os itens além dos primeiros saem só com o texto e, no limite, só com a contagem; o
 * e-mail diz que a lista completa está na aba. Puro. */
export function checklistEmbargoEmail(input: ChecklistEmbargoInput): ChecklistEmbargoEmail | null {
  if (!input.items.length) return null;
  const items: Item[] = input.items.map(streak => ({
    text: clip(streak.text, MAX.item) || 'Item sem texto',
    occurrences: occurrencesOf(streak),
  }));
  const total = items.length;
  let email = compose(input, items, total, total);
  if (fitsEmbargoLimits(email)) return email;
  // Menos itens com o histórico; os outros, só pelo texto.
  for (let detailed = total - 1; detailed >= 0; detailed--) {
    email = compose(input, items, detailed, total);
    if (fitsEmbargoLimits(email)) return email;
  }
  // Por último, menos itens citados pelo texto.
  for (let named = total - 1; named >= 0; named--) {
    email = compose(input, items, 0, named);
    if (fitsEmbargoLimits(email)) return email;
  }
  return email;
}

function compose(input: ChecklistEmbargoInput, items: readonly Item[], detailed: number, named: number): ChecklistEmbargoEmail {
  const { run } = input;
  const work = clip(input.workName, MAX.work);
  const equipment = clip(input.equipment.name, MAX.equipment) || clip(run.modelName, MAX.equipment) || 'Equipamento';
  const model = clip(run.modelName, MAX.model);
  const location = clip(run.location, MAX.location);
  const firstName = clip(input.firstName, MAX.firstName);
  const link = safeLink(checklistLink(input.origin, run.workId));

  const subject = `Embargo do equipamento ${equipment}${location ? ` (${location})` : ''}: ${EMBARGO_STREAK}ª não conformidade seguida${
    work ? ` · ${work}` : ''
  }`
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, MAX_SUBJECT);
  const greeting = firstName ? `Olá, ${firstName}.` : 'Olá.';
  const lead =
    items.length === 1
      ? `O item abaixo foi apontado como não conforme pela ${EMBARGO_STREAK}ª inspeção seguida no checklist deste equipamento. O equipamento fica embargado até a correção.`
      : `Os ${items.length} itens abaixo foram apontados como não conformes pela ${EMBARGO_STREAK}ª inspeção seguida no checklist deste equipamento. O equipamento fica embargado até a correção.`;
  const facts: [string, string][] = [
    ['Obra', work || '—'],
    ['Equipamento', equipment],
    ['Checklist', `${model || '—'} · ${FREQUENCY_LABEL[run.frequency] ?? ''}`],
    ...(location ? [['Local', location] as [string, string]] : []),
  ];
  const listed = input.recipients.slice(0, MAX_LISTED_RECIPIENTS).map(embargoRecipientLabel);
  const extra = input.recipients.length - listed.length;
  const sentTo = listed.length
    ? `Enviado para: ${listed.join(', ')}${extra > 0 ? ` e mais ${plural(extra, 'pessoa', 'pessoas')}` : ''}.`
    : '';
  const withHistory = items.slice(0, detailed);
  const byText = items.slice(detailed, Math.max(detailed, named));
  const unlisted = items.length - withHistory.length - byText.length;
  const lost = [
    byText.length ? `${plural(byText.length, 'item', 'itens')} sem o histórico` : '',
    unlisted > 0 ? `${plural(unlisted, 'item', 'itens')} de fora` : '',
  ].filter(Boolean);
  const cut = lost.length ? `Resumido para caber no e-mail: ${lost.join(' e ')}. A aba do checklist tem tudo.` : '';

  // HTML
  const html: string[] = [
    `<p style="margin:0 0 12px">${esc(greeting)}</p>`,
    `<p style="margin:0 0 16px">${esc(lead)}</p>`,
    `<table width="100%" cellspacing="0" cellpadding="5" border="0" style="border-collapse:collapse;font-size:14px;margin:0 0 4px">${facts
      .map(
        ([label, value]) =>
          `<tr valign="top" style="border-bottom:1px solid #eef2f5"><td style="padding-left:0;white-space:nowrap;width:1%;${SMALL}">${esc(label)}</td><td><b>${esc(value)}</b></td></tr>`,
      )
      .join('\n')}</table>`,
  ];
  for (const item of withHistory) {
    html.push(
      `<table ${LAYOUT} style="margin:20px 0 6px"><tr><td style="padding:10px 12px;background:${BAD.bg};border:1px solid ${BAD.line};border-radius:10px;color:${BAD.fg}"><div style="font-size:11px;letter-spacing:.05em;text-transform:uppercase;font-weight:700">Não conforme ${EMBARGO_STREAK} vezes seguidas</div><div style="font-size:15px;font-weight:700">${esc(item.text)}</div></td></tr></table>`,
      `<table width="100%" cellspacing="0" cellpadding="6" border="0" style="border-collapse:collapse;font-size:13px;line-height:1.4">${item.occurrences
        .map((occurrence, index) => `<tr valign="top" style="border-bottom:1px solid #eef2f5">${occurrenceHtml(occurrence, index)}</tr>`)
        .join('\n')}</table>`,
    );
  }
  if (byText.length) {
    html.push(
      `<p style="margin:20px 0 6px;font-weight:700;color:${BAD.fg}">Também com a ${EMBARGO_STREAK}ª não conformidade seguida:</p>`,
      `<ul style="margin:0;padding:0 0 0 18px;font-size:14px">${byText.map(item => `<li style="margin:0 0 4px">${esc(item.text)}</li>`).join('\n')}</ul>`,
    );
  }
  html.push(
    `<table ${LAYOUT} style="margin:22px 0 0"><tr><td style="padding:12px 14px;background:${WARN.bg};border:1px solid ${WARN.line};border-radius:10px;color:${WARN.fg};font-size:14px"><b>O que fazer:</b> ${esc(INSTRUCTION)}</td></tr></table>`,
  );
  if (link) {
    html.push(
      `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:18px 0 0"><tr><td style="background:${HEAD};border-radius:10px"><a href="${esc(link)}" style="display:inline-block;padding:10px 18px;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600">Abrir o checklist de equipamentos</a></td></tr></table>`,
    );
  }
  if (cut) html.push(`<p style="margin:16px 0 0;${SMALL}">${esc(cut)}</p>`);
  if (sentTo) html.push(`<p style="margin:${cut ? 8 : 20}px 0 0;font-size:13px;color:#0d1f2b">${esc(sentTo)}</p>`);
  html.push(`<p style="margin:8px 0 0;${SMALL}">${esc(RULE)}</p>`);

  // Texto
  const text: string[] = [greeting, '', lead, '', ...facts.map(([label, value]) => `${label}: ${value}`), ''];
  for (const item of withHistory) {
    text.push(
      `NÃO CONFORME ${EMBARGO_STREAK} VEZES SEGUIDAS: ${item.text}`,
      ...item.occurrences.flatMap((occurrence, index) => occurrenceText(occurrence, index)),
      '',
    );
  }
  if (byText.length) text.push(`TAMBÉM COM A ${EMBARGO_STREAK}ª NÃO CONFORMIDADE SEGUIDA`, ...byText.map(item => `- ${item.text}`), '');
  text.push('O QUE FAZER', INSTRUCTION, '');
  if (link) text.push(`Abrir o checklist de equipamentos: ${link}`, '');
  if (cut) text.push(cut, '');
  if (sentTo) text.push(sentTo, '');
  text.push(RULE, '', OBRA360_FOOTER);

  return { subject, html: frameHtml(subject, html.join('\n')), text: text.join('\n') };
}

const ordinal = (index: number) => `${index + 1}ª inspeção`;

function occurrenceHtml(occurrence: Occurrence, index: number): string {
  const lines = [
    `<b>${esc(occurrence.day)}</b> · ${esc(occurrence.operator ? `Operador: ${occurrence.operator}` : 'Operador não informado')}`,
    `Não conformidade: ${esc(occurrence.note || 'sem descrição')}`,
    occurrence.treatment
      ? `<span style="color:${MUTED}">Tratativa do TST${occurrence.treatedBy ? ` (${esc(occurrence.treatedBy)})` : ''}: ${esc(occurrence.treatment)}</span>`
      : '',
  ].filter(Boolean);
  return `<td style="padding-left:0;white-space:nowrap;width:1%;${SMALL}">${esc(ordinal(index))}</td><td>${lines.join('<br>')}</td>`;
}

function occurrenceText(occurrence: Occurrence, index: number): string[] {
  return [
    `- ${ordinal(index)}, ${occurrence.day} · ${occurrence.operator ? `Operador: ${occurrence.operator}` : 'Operador não informado'}`,
    `  Não conformidade: ${occurrence.note || 'sem descrição'}`,
    ...(occurrence.treatment
      ? [`  Tratativa do TST${occurrence.treatedBy ? ` (${occurrence.treatedBy})` : ''}: ${occurrence.treatment}`]
      : []),
  ];
}

/** Moldura do Obra 360 (a mesma do relatório semanal e da `molduraObra360` do Takt Hub, de quando ele entregava:
 * faixa azul-escura, listra, rodapé padrão), em 600 px. Tabelas para o layout e estilo inline em tudo, para o Gmail, o Outlook e o Apple Mail desenharem igual. */
function frameHtml(subject: string, body: string): string {
  return `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f7f9">
<table ${LAYOUT} style="background:#f4f7f9">
<tr><td align="center" style="padding:24px 12px">
<table ${LAYOUT} style="max-width:600px;background:#ffffff;border:1px solid #dde6ed;border-radius:16px;overflow:hidden;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#0d1f2b">
<tr><td style="background:${HEAD};padding:18px 24px;color:#ffffff;font-size:18px;font-weight:700">Obra 360<span style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#8cc6e4;font-weight:600">&nbsp;· Checklist de equipamentos</span></td></tr>
<tr><td style="height:4px;background:${BAD.fg};font-size:0;line-height:0">&nbsp;</td></tr>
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

/** Perfis com a obra (`work_ids`, a mesma regra de acesso das rotas) e a permissão "Aviso de embargo". */
async function listEmbargoEngineers(client: SupabaseClient, workId: string): Promise<{ id: string; name: string }[]> {
  const { data, error } = await client
    .from('profiles')
    .select('id, name')
    .contains('module_access', [CHECKLIST_EMBARGO_PERMISSION])
    .contains('work_ids', [workId]);
  if (error) throw new Error(`Falha ao ler os engenheiros do aviso de embargo (${error.code ?? 'sem código'}).`);
  return ((data ?? []) as { id: string; name: string }[]).map(row => ({ id: row.id, name: row.name }));
}

/** Os TSTs e os engenheiros da obra, sem repetir. A falha de uma das listas não impede o envio à outra: o embargo
 * só avisa uma vez, na inspeção que completa a sequência. */
async function loadEmbargoRecipients(client: SupabaseClient, workId: string, log: (part: string, cause: unknown) => void) {
  const [tsts, engineers] = await Promise.allSettled([listInspectors(workId), listEmbargoEngineers(client, workId)]);
  if (tsts.status === 'rejected') log('tst', tsts.reason);
  if (engineers.status === 'rejected') log('engenheiros', engineers.reason);
  if (tsts.status === 'rejected' && engineers.status === 'rejected') return [];
  return mergeEmbargoRecipients(tsts.status === 'fulfilled' ? tsts.value : [], engineers.status === 'fulfilled' ? engineers.value : []);
}

/** Grava o e-mail de uma pessoa na fila. O endereço é lido do Supabase Auth dentro de `enqueueOutboundEmail`, e a
 * falha sai só com o código: a mensagem do Auth ou do Postgres pode citar o endereço, e ele não vai a log. */
async function enqueue(client: SupabaseClient, email: ChecklistEmbargoEmail, runId: string, recipientId: string): Promise<void> {
  await enqueueOutboundEmail(
    {
      kind: CHECKLIST_EMBARGO_KIND,
      toUserId: recipientId,
      subject: email.subject,
      html: email.html,
      text: email.text,
      idempotencyKey: checklistEmbargoKey(runId, recipientId),
    },
    client,
  );
}

/** Confere se a inspeção nova `run` leva algum item à 3ª não conformidade seguida (contando com `runs`, as inspeções
 * da obra na janela da aba; `run` pode ou não estar nela) e, se levar, avisa por e-mail os TSTs e os engenheiros da
 * obra, um e-mail por pessoa com todos os itens. Nunca lança: cada falha vira uma linha de log, sem endereço nem
 * texto da inspeção. Devolve quantos avisos entraram na fila. */
export async function notifyChecklistEmbargo(input: {
  run: ChecklistRun;
  runs: readonly ChecklistRun[];
  equipment: Pick<ChecklistEquipment, 'name'>;
  workName: string;
  origin: string;
  route: string;
}): Promise<number> {
  const { run } = input;
  const route = `${input.route} (e-mail de embargo)`;
  try {
    const items = embargoTrigger(input.runs, run);
    if (!items.length) return 0;
    const client = getServiceClient();
    const recipients = await loadEmbargoRecipients(client, run.workId, (part, cause) =>
      logRouteError(route, cause, { workId: run.workId, runId: run.id, part }),
    );
    const results = await Promise.allSettled(
      recipients.map(async person => {
        const email = checklistEmbargoEmail({ ...input, items, recipients, firstName: person.name.trim().split(/\s+/)[0] });
        if (!email || !fitsEmbargoLimits(email)) throw new Error('E-mail de embargo fora do limite da fila.');
        await enqueue(client, email, run.id, person.id);
      }),
    );
    results.forEach((result, at) => {
      if (result.status === 'rejected')
        logRouteError(route, result.reason, { workId: run.workId, runId: run.id, toUserId: recipients[at].id });
    });
    return results.filter(result => result.status === 'fulfilled').length;
  } catch (error) {
    logRouteError(route, error, { workId: run.workId, runId: run.id });
    return 0;
  }
}
