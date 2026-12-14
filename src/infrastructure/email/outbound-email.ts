import type { SupabaseClient } from '@supabase/supabase-js';
import { getServiceClient } from '../repositories/supabase/client';

/** Fila de e-mail do próprio Obra 360 (0076, 11/12/2026). Todo e-mail do sistema sai pela caixa
 * aplicativo@atrincorporadora.com.br ("ATR · Obra 360 (não responda)"), e não mais pela fila do Takt Hub
 * (nao-responda@taktengenharia.com.br).
 *
 * Aqui só se grava o e-mail PRONTO (assunto, HTML e texto) na tabela `outbound_emails`. Quem entrega é o fluxo
 * "Obra 360 · fila de e-mail" do n8n da ATR (`n8n/obra360-fila-email.json`): a cada minuto ele pega as linhas
 * (`outbound_email_claim`), chama o subfluxo do Thiago que envia pela caixa aplicativo@ e grava o resultado
 * (`outbound_email_mark`). Detalhes em `docs/email.md`.
 *
 * Regras de sempre: o endereço vem do Supabase Auth (`profiles` não tem e-mail) e nunca vai a log; quem chama trata
 * a falha como aviso perdido, nunca como falha do comando; a chave de idempotência identifica o evento e a pessoa,
 * então repetir o pedido não duplica o e-mail. */

export const OUTBOUND_MAX_SUBJECT = 200;
export const OUTBOUND_MAX_HTML = 65_000;
export const OUTBOUND_MAX_TEXT = 20_000;

export interface OutboundEmail {
  /** `obra360.<algo>`: o tipo do aviso (ex.: `obra360.pendencia`, `obra360.resumo_semanal`). */
  kind: string;
  /** Destinatário: o id do Supabase Auth. O endereço é lido de lá na hora de gravar. */
  toUserId: string;
  subject: string;
  /** Documento inteiro, começando por `<!doctype html`. */
  html: string;
  text: string;
  idempotencyKey: string;
}

/** Assunto em uma linha, sem quebra, até 200 caracteres. Puro. */
export const outboundSubject = (subject: string) =>
  subject
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, OUTBOUND_MAX_SUBJECT);

/** O motivo de o e-mail não caber na fila, ou `null` se cabe (as mesmas regras das checagens da tabela). Puro. */
export function outboundEmailProblem(email: OutboundEmail): string | null {
  if (!/^obra360\.[a-z0-9_]+$/.test(email.kind)) return 'tipo fora do padrão obra360.<nome>';
  if (!email.idempotencyKey || email.idempotencyKey.length > 300) return 'chave de idempotência vazia ou longa demais';
  const subject = outboundSubject(email.subject);
  if (!subject) return 'assunto vazio';
  if (!/^\s*<!doctype html/i.test(email.html)) return 'HTML não começa por <!doctype html';
  if (email.html.length > OUTBOUND_MAX_HTML) return `HTML acima de ${OUTBOUND_MAX_HTML} caracteres`;
  if (!email.text.trim()) return 'texto vazio';
  if (email.text.length > OUTBOUND_MAX_TEXT) return `texto acima de ${OUTBOUND_MAX_TEXT} caracteres`;
  return null;
}

/** Endereço do destinatário no Supabase Auth. Lança só com o código: a mensagem do Auth pode citar o endereço. */
export async function recipientAddress(userId: string, client: SupabaseClient = getServiceClient()): Promise<string> {
  const user = await client.auth.admin.getUserById(userId);
  const address = user.data?.user?.email?.trim().toLowerCase();
  if (user.error || !address) throw new Error(`Destinatário sem e-mail no Supabase Auth (${user.error?.code ?? 'sem endereço'}).`);
  return address;
}

/** Grava um e-mail na fila. `created` é `false` quando a mesma chave já estava lá (nada é gravado de novo). Lança em
 * qualquer falha, só com o código do erro: a mensagem do Postgres pode citar o endereço ou o assunto. */
export async function enqueueOutboundEmail(
  email: OutboundEmail,
  client: SupabaseClient = getServiceClient(),
): Promise<{ created: boolean }> {
  const problem = outboundEmailProblem(email);
  if (problem) throw new Error(`E-mail fora do formato da fila (${problem}).`);
  const address = await recipientAddress(email.toUserId, client);
  const { data, error } = await client
    .from('outbound_emails')
    .upsert(
      {
        kind: email.kind,
        idempotency_key: email.idempotencyKey,
        to_user_id: email.toUserId,
        to_email: address,
        subject: outboundSubject(email.subject),
        html: email.html,
        text_body: email.text,
      },
      { onConflict: 'idempotency_key', ignoreDuplicates: true },
    )
    .select('id');
  if (error) throw new Error(`Falha ao gravar o e-mail na fila (${error.code ?? 'sem código'}).`);
  return { created: Array.isArray(data) && data.length > 0 };
}

/** Situação de uma linha, no vocabulário comum à fila do Takt Hub (`takt.email_outbox`) e à do Obra 360. */
export type OutboundStatus = 'pending' | 'sending' | 'sent' | 'failed' | 'cancelled';

export interface OutboundRow {
  to_user_id: string;
  idempotency_key: string;
  status: OutboundStatus;
  sent_at: string | null;
  created_at: string;
}

/** Linhas das duas filas (a do Obra 360 e, para o histórico de antes da V1.34.2 (14/12/2026), a do Takt Hub) para as pessoas,
 * cuja chave começa por `keyPrefix`, criadas desde `sinceIso`. Só leitura. A fila do Takt é lida só para o histórico:
 * se a leitura falhar lá, vale só a do Obra 360. Mais nova primeiro. */
export async function loadOutboundRows(
  userIds: readonly string[],
  keyPrefix: string,
  sinceIso: string,
  client: SupabaseClient = getServiceClient(),
): Promise<OutboundRow[]> {
  if (!userIds.length) return [];
  const columns = 'to_user_id, idempotency_key, status, sent_at, created_at';
  const pattern = `${keyPrefix}%`;
  const [own, takt] = await Promise.all([
    client
      .from('outbound_emails')
      .select(columns)
      .in('to_user_id', [...userIds])
      .like('idempotency_key', pattern)
      .gte('created_at', sinceIso)
      .order('created_at', { ascending: false })
      .limit(200),
    client
      .schema('takt')
      .from('email_outbox')
      .select(columns)
      .in('to_user_id', [...userIds])
      .like('idempotency_key', pattern)
      .gte('created_at', sinceIso)
      .order('created_at', { ascending: false })
      .limit(200),
  ]);
  if (own.error) throw new Error(`Falha ao ler a fila de e-mail (${own.error.code ?? 'sem código'}).`);
  const rows = [...((own.data ?? []) as OutboundRow[]), ...(takt.error ? [] : ((takt.data ?? []) as OutboundRow[]))];
  return rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
}
