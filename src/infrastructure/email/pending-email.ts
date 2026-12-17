import type { SupabaseClient } from '@supabase/supabase-js';
import { PENDING_STATUS_LABELS } from '../../domain/pending-board';
import type { PendingNotification } from '../../application/use-cases/pending-commands';
import { enqueueOutboundEmail } from './outbound-email';
import { emailButton, escapeHtml, httpsLink, isoToBrDate, OBRA360_EMAIL_FOOTER, obra360Frame, shortText } from './obra360-frame';

/** Aviso por e-mail da Lista de pendência (o Kanban do Quadro de Restrições, aba 1.4): alguém foi marcado com @ na
 * conversa de um card ou recebeu o card como responsável.
 *
 * Desde a V1.37.2 (16/12/2026) o Obra 360 monta o e-mail inteiro (assunto, HTML e texto) e grava na fila própria
 * (`outbound_emails`, migração 0076, por `enqueueOutboundEmail`); quem entrega é o fluxo do n8n da ATR, pela caixa
 * aplicativo@atrincorporadora.com.br (detalhes em `docs/email.md`). Até então só se enfileirava o conteúdo (o payload
 * `obra360.pendencia`) na fila do Takt Hub, e o desenho era feito lá: ele foi trazido para cá sem mudar nada (moldura,
 * textos, cortes e regra do link), para o e-mail sair igual ao que as pessoas já recebiam. O conteúdo continua com os
 * mesmos campos (`PendingEmailPayload`) e o desenho sai dele (`renderPendingEmail`). Este arquivo se chamava
 * `takt-outbox.ts`.
 *
 * O aviso nunca derruba o comando: quem chama trata a falha como aviso perdido. Nenhum endereço nem texto do usuário
 * vai a log; as falhas saem só com o código. */

export const PENDING_EMAIL_KIND = 'obra360.pendencia';
/** A mensagem entra até 1.200 caracteres; o resto fica no card ("A mensagem continua no card."). */
const MAX_TEXT = 1200;
const MAX_SUBJECT = 200;

/** O conteúdo do aviso, já resolvido (nomes, obra, coluna por extenso, link). São os campos do antigo contrato
 * `obra360.pendencia` do Takt Hub; o HTML e o texto saem daqui (`renderPendingEmail`). */
export interface PendingEmailPayload {
  motivo: 'mencao' | 'atribuicao';
  autorNome: string;
  /** Primeiro nome de quem recebe, para a saudação. */
  primeiroNome?: string;
  obra: string;
  cardTitulo: string;
  /** Só na menção: a mensagem em que a pessoa foi marcada, até 1.200 caracteres. */
  texto?: string;
  /** A mensagem passou de 1.200 caracteres. */
  truncado?: boolean;
  /** Data de entrega do card (AAAA-MM-DD). */
  entrega: string;
  /** Coluna do quadro, já por extenso ("Fazendo"). */
  status: string;
  responsavelNome: string;
  /** Endereço do card no Obra 360; só vira botão se for https. */
  link: string;
}
export interface PendingEmail {
  toUserId: string;
  subject: string;
  idempotencyKey: string;
  payload: PendingEmailPayload;
  /** Documento inteiro, começando por `<!doctype html`. */
  html: string;
  text: string;
}

/** Endereço do card no Quadro de Restrições (aba 1.4). Os e-mails antigos trazem `vagoes?visao=pendencias&card=`, que redireciona. `origin` é o endereço público do sistema (`publicOrigin`, em `../public-origin`). */
export const pendingCardLink = (origin: string, workId: string, cardId: string) =>
  `${origin}/obras/${encodeURIComponent(workId)}/restricoes?card=${cardId}`;

const subjectLine = (text: string) =>
  text
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, MAX_SUBJECT);

/** HTML e texto do aviso. Porte fiel de `renderObraPendencia` do Takt Hub: "Fulano marcou você" / "Fulano atribuiu a
 * você", a mensagem (só na menção), a situação do card numa linha e o botão para abri-lo. O link só entra se for https;
 * sem ele, o e-mail sai sem botão. Puro. */
export function renderPendingEmail(payload: PendingEmailPayload): { html: string; text: string } {
  const name = shortText(payload.primeiroNome, 40);
  const author = shortText(payload.autorNome, 80) ?? 'Alguém';
  const card = shortText(payload.cardTitulo, 200) ?? 'Pendência';
  const work = shortText(payload.obra, 80);
  const assignment = payload.motivo === 'atribuicao';
  const message = !assignment && typeof payload.texto === 'string' ? payload.texto.trim().slice(0, MAX_TEXT) : '';
  const due = isoToBrDate(payload.entrega);
  const status = shortText(payload.status, 30);
  const responsible = shortText(payload.responsavelNome, 80);
  const link = httpsLink(payload.link);
  const greeting = name ? `Oi, ${name}.` : 'Oi.';
  const where = work ? ` da obra ${work}` : '';
  const who = assignment
    ? `${author} colocou você como responsável por uma pendência${where}.`
    : `${author} marcou você na conversa de uma pendência${where}.`;
  const situation = [due ? `Entrega ${due}` : null, status, responsible && !assignment ? `Responsável: ${responsible}` : null]
    .filter(Boolean)
    .join(' · ');
  const continues = payload.truncado && message ? 'A mensagem continua no card.' : null;

  const text = [
    greeting,
    '',
    who,
    '',
    card,
    ...(message ? ['', `"${message}"`] : []),
    ...(continues ? ['', continues] : []),
    ...(situation ? ['', situation] : []),
    ...(link ? ['', `Abrir o card: ${link}`] : []),
    '',
    OBRA360_EMAIL_FOOTER,
  ].join('\n');

  // O espaçamento das linhas do corpo é o mesmo do modelo do Takt Hub, para o HTML sair idêntico.
  const html = obra360Frame(
    `<p style="margin:0 0 16px">${escapeHtml(greeting)}</p>
     <p style="margin:0 0 16px;font-size:14px;color:#59738a">${escapeHtml(who)}</p>
     <h1 style="margin:0 0 12px;font-size:20px;line-height:1.3">${escapeHtml(card)}</h1>
     ${message ? `<p style="margin:0 0 16px;padding:12px 14px;background:#f4f7f9;border-radius:10px">${escapeHtml(message).replace(/\n/g, '<br>')}</p>` : ''}
     ${continues ? `<p style="margin:0 0 16px;font-size:13px;color:#59738a">${escapeHtml(continues)}</p>` : ''}
     ${situation ? `<p style="margin:0 0 16px;font-size:14px;color:#59738a">${escapeHtml(situation)}</p>` : ''}
     ${link ? emailButton(link, 'Abrir o card') : ''}`,
    'Lista de pendência',
  );
  return { html, text };
}

/** Assunto, chave de idempotência, conteúdo, HTML e texto de um aviso. Puro: a obra, a origem do endereço e o instante
 * vêm de fora. A chave identifica o evento e não leva nome nem endereço: a menção é única por mensagem e pessoa; a
 * atribuição leva o instante, porque o mesmo card pode voltar para a mesma pessoa. O formato da chave é o mesmo de
 * quando o aviso ia pela fila do Takt Hub. */
export function pendingEmail(
  notification: PendingNotification,
  ctx: { workId: string; workName: string; origin: string; now: string },
): PendingEmail {
  const { reason, userId, cardId, cardTitle, authorName } = notification;
  const obra = ctx.workName;
  const firstName = notification.userName.trim().split(/\s+/)[0];
  const text = notification.text ?? '';
  const payload: PendingEmailPayload = {
    motivo: reason,
    autorNome: authorName,
    ...(firstName ? { primeiroNome: firstName } : {}),
    obra,
    cardTitulo: cardTitle,
    ...(reason === 'mencao' && text ? { texto: text.slice(0, MAX_TEXT), ...(text.length > MAX_TEXT ? { truncado: true } : {}) } : {}),
    entrega: notification.dueDate,
    status: PENDING_STATUS_LABELS[notification.status],
    responsavelNome: notification.responsibleName,
    link: pendingCardLink(ctx.origin, ctx.workId, cardId),
  };
  return {
    toUserId: userId,
    subject: subjectLine(
      reason === 'mencao'
        ? `${authorName} marcou você em "${cardTitle}" (${obra})`
        : `${authorName} atribuiu a você "${cardTitle}" (${obra})`,
    ),
    idempotencyKey:
      reason === 'mencao'
        ? `${PENDING_EMAIL_KIND}:mencao:${notification.messageId}:${userId}`
        : `${PENDING_EMAIL_KIND}:atribuicao:${cardId}:${userId}:${ctx.now}`,
    payload,
    ...renderPendingEmail(payload),
  };
}

/** Grava o aviso na fila do Obra 360. O endereço é lido do Supabase Auth por `enqueueOutboundEmail` (`profiles` não
 * tem e-mail). `created` é `false` quando a mesma chave já estava na fila. Lança em qualquer falha, só com o código: a
 * mensagem do Postgres ou do Auth pode citar o endereço, e ele não vai a log. `client` só nos testes. */
export function enqueuePendingEmail(email: PendingEmail, client?: SupabaseClient): Promise<{ created: boolean }> {
  return enqueueOutboundEmail(
    {
      kind: PENDING_EMAIL_KIND,
      toUserId: email.toUserId,
      subject: email.subject,
      html: email.html,
      text: email.text,
      idempotencyKey: email.idempotencyKey,
    },
    client,
  );
}
