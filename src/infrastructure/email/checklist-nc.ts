import type { SupabaseClient } from '@supabase/supabase-js';
import {
  FREQUENCY_LABEL,
  formatChecklistDay,
  operatorLabel,
  type ChecklistEquipment,
  type ChecklistRun,
} from '../../domain/equipment-checklist';
import { logRouteError } from '../log';
import { listInspectors } from '../repositories/supabase/safety-repository';
import { emailButton, escapeHtml, httpsLink, OBRA360_EMAIL_FOOTER, obra360Frame, shortText } from './obra360-frame';
import { enqueueOutboundEmail } from './outbound-email';

/** Aviso ao TST da obra quando uma inspeção do checklist de equipamentos é registrada com item não conforme
 * (17/11/2026, pedido da equipe de SST: "quando algum item não conforme é possível ele comunicar o TST da
 * obra?").
 *
 * Desde a V1.34.2 (14/12/2026) o Obra 360 monta o e-mail inteiro (assunto, HTML e texto, um por pessoa, com o primeiro nome na
 * saudação) e grava na fila própria (`outbound_emails`, migração 0076, por `enqueueOutboundEmail`); quem entrega é o
 * fluxo do n8n da ATR, pela caixa aplicativo@atrincorporadora.com.br (detalhes em `docs/email.md`). Até então só se
 * enfileirava o conteúdo (o payload `obra360.checklist_nc`) na fila do Takt Hub, e o desenho era feito lá: ele foi
 * trazido para cá sem mudar nada (moldura, textos, cortes, "e mais X" e regra do link), para o e-mail sair igual ao que
 * os TSTs já recebiam. O conteúdo continua com os mesmos campos (`ChecklistNcPayload`) e o desenho sai dele
 * (`renderChecklistNcEmail`).
 *
 * O aviso nunca derruba a gravação da inspeção: cada falha vira uma linha de log, sem endereço nem texto da inspeção,
 * só com o código do erro. */

export const CHECKLIST_NC_KIND = 'obra360.checklist_nc';
const MAX_SUBJECT = 200;
/** Até 10 itens no e-mail; os outros entram só na conta ("e mais X"). */
const MAX_ITEMS = 10;
const MAX_ITEM_TEXT = 140;
const MAX_ITEM_NOTE = 200;

/** O conteúdo do aviso, sem o nome de quem recebe (que entra por pessoa). São os campos do antigo contrato
 * `obra360.checklist_nc` do Takt Hub; o HTML e o texto saem daqui (`renderChecklistNcEmail`). */
export interface ChecklistNcPayload {
  /** Primeiro nome de quem recebe, para a saudação. */
  primeiroNome?: string;
  obra: string;
  equipamento: string;
  checklist: string;
  /** Já por extenso: "Diário", "Semanal", "Mensal", "Liberação". */
  periodicidade: string;
  /** Nº do equipamento ou pavimento informado por quem preencheu. */
  local?: string;
  /** Quem preencheu, com a empresa junto: "José da Silva (Construtora X)". */
  operador?: string;
  /** 'qr' = operador pelo QR, sem login; 'tela' = registrado no sistema. */
  origem: 'qr' | 'tela';
  /** Data da inspeção (dd/mm/aaaa). */
  data: string;
  /** Quantos itens ficaram não conformes (1 ou mais). */
  total: number;
  /** Os não conformes que entram no e-mail (1 a 10). */
  itens: { texto: string; descricao: string }[];
  /** Endereço do checklist no Obra 360; só vira botão se for https. */
  link: string;
}
export interface ChecklistNcEmail {
  subject: string;
  payload: ChecklistNcPayload;
}

export const checklistLink = (origin: string, workId: string) => `${origin}/obras/${encodeURIComponent(workId)}/checklist`;

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Assunto e conteúdo do aviso, sem o nome de quem recebe. `null` quando a inspeção não tem não conformidade.
 * Puro: a obra, o equipamento e a origem do endereço vêm de fora.
 *
 * Até a V1.34.2 (14/12/2026) os itens também paravam antes dos 10 se o payload passasse de 3.400 bytes (o teto da fila do Takt
 * era 4096 bytes por payload). A fila do Obra 360 aceita o e-mail pronto até 65.000 caracteres de HTML, e 10 itens no
 * limite de tamanho, mesmo com todo caractere escapado, ficam bem abaixo disso: o corte por bytes saiu. */
export function checklistNcEmail(
  run: ChecklistRun,
  ctx: { workName: string; equipment: Pick<ChecklistEquipment, 'name'>; origin: string },
): ChecklistNcEmail | null {
  const issues = run.answers.filter(a => a.answer === 'nc');
  if (!issues.length) return null;
  const payload: ChecklistNcPayload = {
    obra: ctx.workName,
    equipamento: ctx.equipment.name,
    checklist: run.modelName,
    periodicidade: FREQUENCY_LABEL[run.frequency],
    ...(run.location ? { local: run.location } : {}),
    // A empresa vai junto do nome ("José da Silva (Construtora X)"), no mesmo campo de sempre.
    ...(operatorLabel(run) ? { operador: operatorLabel(run) } : {}),
    origem: run.source === 'link' ? 'qr' : 'tela',
    data: formatChecklistDay(run.doneOn),
    total: issues.length,
    itens: issues
      .slice(0, MAX_ITEMS)
      .map(issue => ({ texto: clip(issue.text, MAX_ITEM_TEXT), descricao: clip(issue.note, MAX_ITEM_NOTE) })),
    link: checklistLink(ctx.origin, run.workId),
  };
  const where = run.location ? ` (${run.location})` : '';
  const subject = `Não conformidade no checklist: ${ctx.equipment.name}${where} · ${run.modelName} (${ctx.workName})`;
  return {
    subject: subject
      .replace(/[\r\n]+/g, ' ')
      .trim()
      .slice(0, MAX_SUBJECT),
    payload,
  };
}

/** Um item não conforme, em vermelho claro, com a descrição embaixo. O espaçamento das linhas é o mesmo do modelo do
 * Takt Hub, para o HTML sair idêntico. */
const itemHtml = (item: { texto: string; descricao: string | null }) =>
  `<tr><td style="padding:10px 14px;background:#fff1f2;border:1px solid #fecdd3;border-radius:10px">
               <div style="font-size:15px;font-weight:600">${escapeHtml(item.texto)}</div>
               ${item.descricao ? `<div style="margin-top:4px;font-size:14px;color:#59738a">${escapeHtml(item.descricao)}</div>` : ''}
             </td></tr>
             <tr><td style="height:8px;font-size:0;line-height:0">&nbsp;</td></tr>`;

/** HTML e texto do aviso. Porte fiel de `renderObraChecklistNc` do Takt Hub: "O checklist X de Y (obra) foi registrado
 * em dd/mm/aaaa com N itens não conformes", a situação numa linha (periodicidade, local e quem preencheu), os itens
 * não conformes com a descrição de cada um, "e mais X" quando nem todos entraram, e o botão para abrir o checklist. O
 * link só entra se for https; sem ele, o e-mail sai sem botão. Puro. */
export function renderChecklistNcEmail(payload: ChecklistNcPayload): { html: string; text: string } {
  const name = shortText(payload.primeiroNome, 40);
  const work = shortText(payload.obra, 80);
  const equipment = shortText(payload.equipamento, 120) ?? 'equipamento';
  const checklist = shortText(payload.checklist, 160);
  const frequency = shortText(payload.periodicidade, 30);
  const location = shortText(payload.local, 80);
  const operator = shortText(payload.operador, 80);
  const byQr = payload.origem === 'qr';
  const day = /^\d{2}\/\d{2}\/\d{4}$/.test(payload.data) ? payload.data : null;
  const items = payload.itens
    .slice(0, MAX_ITEMS)
    .map(item => ({ texto: shortText(item.texto, 300), descricao: shortText(item.descricao, 600) }))
    .filter((item): item is { texto: string; descricao: string | null } => item.texto !== null);
  const informed = Number.isFinite(payload.total) ? Math.floor(payload.total) : 0;
  const total = Math.max(informed, items.length, 1);
  const rest = total - items.length;
  const link = httpsLink(payload.link);

  const greeting = name ? `Oi, ${name}.` : 'Oi.';
  const howMany = total === 1 ? '1 item não conforme' : `${total} itens não conformes`;
  const sentence = `O checklist${checklist ? ` ${checklist}` : ''} de ${equipment}${work ? ` (${work})` : ''} foi registrado${day ? ` em ${day}` : ''} com ${howMany}.`;
  const who = operator ? `Preenchido por ${operator}${byQr ? ' pelo QR' : ''}` : byQr ? 'Preenchido pelo QR' : null;
  const situation = [frequency, location ? `Local: ${location}` : null, who].filter(Boolean).join(' · ');
  const more = rest > 0 && items.length > 0 ? `e mais ${rest}` : null;

  const text = [
    greeting,
    '',
    sentence,
    ...(situation ? ['', situation] : []),
    ...(items.length ? ['', ...items.map(item => `- ${item.texto}${item.descricao ? `\n  ${item.descricao}` : ''}`)] : []),
    ...(more ? ['', more] : []),
    ...(link ? ['', `Abrir o checklist: ${link}`] : []),
    '',
    OBRA360_EMAIL_FOOTER,
  ].join('\n');

  const itemsHtml = items.length
    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 16px">${items.map(itemHtml).join('')}</table>`
    : '';

  const html = obra360Frame(
    `<p style="margin:0 0 16px">${escapeHtml(greeting)}</p>
     <p style="margin:0 0 16px">${escapeHtml(sentence)}</p>
     ${situation ? `<p style="margin:0 0 16px;font-size:14px;color:#59738a">${escapeHtml(situation)}</p>` : ''}
     ${itemsHtml}
     ${more ? `<p style="margin:0 0 16px;font-size:14px;color:#59738a">${escapeHtml(more)}</p>` : ''}
     ${link ? emailButton(link, 'Abrir o checklist') : ''}`,
    'Checklist de equipamentos',
  );
  return { html, text };
}

/** Assunto, HTML e texto para uma pessoa: o mesmo aviso, com o primeiro nome dela na saudação. Puro. */
export function checklistNcMessage(email: ChecklistNcEmail, recipientName: string): { subject: string; html: string; text: string } {
  const firstName = recipientName.trim().split(/\s+/)[0];
  return { subject: email.subject, ...renderChecklistNcEmail({ ...(firstName ? { primeiroNome: firstName } : {}), ...email.payload }) };
}

/** A chave identifica a inspeção e a pessoa: repetir o envio não duplica o e-mail. Mesmo formato de quando o aviso ia
 * pela fila do Takt Hub. */
export const checklistNcKey = (runId: string, userId: string) => `${CHECKLIST_NC_KIND}:${runId}:${userId}`;

/** Grava o aviso de uma pessoa na fila do Obra 360. O endereço é lido do Supabase Auth por `enqueueOutboundEmail`.
 * Lança em qualquer falha, só com o código: a mensagem do Auth ou do Postgres pode citar o endereço, e ele não vai a
 * log. `client` só nos testes. */
export function enqueueChecklistNcEmail(
  email: ChecklistNcEmail,
  runId: string,
  recipient: { id: string; name: string },
  client?: SupabaseClient,
): Promise<{ created: boolean }> {
  return enqueueOutboundEmail(
    {
      kind: CHECKLIST_NC_KIND,
      toUserId: recipient.id,
      ...checklistNcMessage(email, recipient.name),
      idempotencyKey: checklistNcKey(runId, recipient.id),
    },
    client,
  );
}

/** Avisa os TSTs que têm a obra (a mesma marcação e a mesma regra de acesso da aba de segurança), menos quem
 * registrou a inspeção. Nunca lança: cada falha vira uma linha de log, sem endereço nem texto da inspeção.
 * Devolve quantos avisos entraram na fila. */
export async function notifyChecklistNc(input: {
  run: ChecklistRun;
  equipment: Pick<ChecklistEquipment, 'name'>;
  workName: string;
  origin: string;
  route: string;
}): Promise<number> {
  const { run, route } = input;
  try {
    const email = checklistNcEmail(run, input);
    if (!email) return 0;
    const recipients = (await listInspectors(run.workId)).filter(person => person.id !== run.createdBy);
    const results = await Promise.allSettled(recipients.map(person => enqueueChecklistNcEmail(email, run.id, person)));
    results.forEach((result, at) => {
      if (result.status === 'rejected')
        logRouteError(`${route} (e-mail)`, result.reason, { workId: run.workId, runId: run.id, toUserId: recipients[at].id });
    });
    return results.filter(result => result.status === 'fulfilled').length;
  } catch (error) {
    logRouteError(`${route} (e-mail)`, error, { workId: run.workId, runId: run.id });
    return 0;
  }
}
