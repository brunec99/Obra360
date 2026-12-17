/** Moldura e peças dos e-mails do Obra 360 que até a V1.37.2 (16/12/2026) o Takt Hub desenhava a partir de um payload (o aviso da
 * Lista de pendência, `pending-email.ts`, e o da não conformidade do checklist, `checklist-nc.ts`). Desde então o
 * Obra 360 monta o e-mail inteiro e grava na fila própria (`outbound_emails`, `outbound-email.ts`); quem entrega é o
 * fluxo do n8n da ATR, pela caixa aplicativo@atrincorporadora.com.br (detalhes em `docs/email.md`).
 *
 * Tudo aqui é cópia fiel das funções de apoio de `supabase/functions/_shared/email-templates.ts` do App-Takt
 * (`molduraObra360`, `botao`, `esc`, `textoCurto`, `dataBr` e `RODAPE_OBRA360`), caractere por caractere no HTML: o
 * e-mail tinha de sair igual ao que as pessoas já recebiam. Por isso esta moldura não tem o `<title>` nem as medidas
 * (corpo 15 px, margens de 24 px) da moldura dos e-mails nascidos aqui (`frameHtml` do relatório semanal e dos avisos
 * de presença, embargo e estoque). Funções puras: o mesmo conteúdo gera sempre o mesmo e-mail. */

export const OBRA360_EMAIL_FOOTER = 'Obra 360 · ATR Incorporadora — mensagem automática, não responda.';

/** Escapa o texto para o HTML (o título do card, os nomes e a mensagem vêm de quem usa o sistema). */
export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Texto de uma linha só: quebras e tabulações viram espaço, sem espaço nas pontas, cortado em `max`. `null` quando
 * não sobra nada (o modelo então usa o texto padrão ou some com a linha). */
export function shortText(value: string | null | undefined, max: number): string | null {
  if (typeof value !== 'string') return null;
  const clean = value.replace(/[\r\n\t]+/g, ' ').trim();
  return clean ? clean.slice(0, max) : null;
}

/** 'AAAA-MM-DD' → 'DD/MM/AAAA'; qualquer outra coisa → `null`. */
export function isoToBrDate(value: string | null | undefined): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  return `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`;
}

/** O link do botão só entra se for https, sem espaço e com até 600 caracteres. Fora disso o e-mail sai sem botão (e a
 * versão em texto, sem a linha do link): melhor sem link do que com um que o programa de e-mail marque como suspeito.
 * Em produção é sempre https; em `http://localhost` (desenvolvimento) o botão some de propósito. */
export function httpsLink(value: string | null | undefined): string | null {
  return typeof value === 'string' && /^https:\/\/\S+$/i.test(value) && value.length <= 600 ? value : null;
}

/** Botão único, em tabela (os programas de e-mail desenham igual). */
export function emailButton(href: string, label: string): string {
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 16px"><tr>
      <td style="background:#0a364d;border-radius:10px">
        <a href="${escapeHtml(href)}" style="display:inline-block;padding:11px 20px;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600">${escapeHtml(label)}</a>
      </td></tr></table>`;
}

/** Documento inteiro: faixa azul-petróleo com "Obra 360 · <seção>" escrito (sem logo), filete azul-claro, cartão
 * branco com o corpo e o rodapé discreto. Tabelas e estilo inline, porque é o que Gmail e Outlook desenham igual.
 * Começa por `<!doctype html`, como a fila exige. */
export function obra360Frame(body: string, section: string, width = 560): string {
  return `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"></head>
<body style="margin:0;padding:0;background:#f4f7f9">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f4f7f9">
    <tr><td align="center" style="padding:28px 12px">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"
             style="max-width:${width}px;background:#ffffff;border:1px solid #dde6ed;border-radius:16px;overflow:hidden;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.55;color:#0d1f2b">
        <tr><td style="background:#0a364d;padding:20px 28px;color:#ffffff;font-size:18px;font-weight:700">Obra 360
          <span style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#8cc6e4;font-weight:600">&nbsp;· ${escapeHtml(section)}</span>
        </td></tr>
        <tr><td style="height:4px;background:#56a9d4;font-size:0;line-height:0">&nbsp;</td></tr>
        <tr><td style="padding:28px 28px 26px">${body}</td></tr>
      </table>
      <p style="margin:18px 0 0;font-family:Arial,sans-serif;font-size:11px;color:#59738a">${escapeHtml(OBRA360_EMAIL_FOOTER)}</p>
    </td></tr>
  </table>
</body>
</html>`;
}
