import type { SupabaseClient } from '@supabase/supabase-js';
import { formatStockMoney, formatStockQuantity, roundMoney } from '../../domain/stock';
import {
  PAIR_ORIGIN_LABEL,
  STOCK_ENTRY_NOTICE_PERMISSION,
  entryLineConversion,
  formatCnpj,
  type StockEntryLine,
  type StockEntryRecord,
} from '../../domain/stock-entry';
import { workPath } from '../../shared/format';
import { logRouteError } from '../log';
import { getServiceClient } from '../repositories/supabase/client';

/** E-mail "Avisar o Suprimentos" da entrada de nota do Estoque (aba 2.5, regra 9 do modelo de 07/12/2026): quando
 * a nota bipada não bate com o pedido de compra, "Salvar entrada" fica travado, nada vai ao Sienge, e o botão
 * "Avisar o Suprimentos" grava a divergência (`stock_entries`, situação `divergent`) e chama este aviso. Ele vai
 * para quem tem a obra e a permissão "Aviso de divergência de nota" (`STOCK_ENTRY_NOTICE_PERMISSION`): o
 * Suprimentos e o engenheiro da obra, marcados na grade de acessos. O almoxarife que bipou só recebe se também tiver
 * a permissão: ele já viu os erros na tela (a mesma escolha do e-mail de embargo, que não acrescenta quem registrou).
 *
 * Mesmo desenho do e-mail de embargo (`checklist-embargo.ts`): o Obra 360 monta o e-mail inteiro (HTML e texto) e o
 * Takt Hub só entrega, pelo modelo `obra360.html` (`takt.email_enqueue` com `p_kind` e `p_template` `obra360.html`,
 * porque o catálogo do Takt Hub só aceita os tipos publicados lá; o tipo próprio `obra360.estoque_divergencia` fica
 * na chave de idempotência, como o `obra360.checklist_embargo` do embargo). Payload `{ html, text }`, até 65000
 * caracteres de HTML começando por `<!doctype html`, 20000 de texto e assunto de até 200 sem quebra de linha. A fila
 * não tem cópia: cada pessoa recebe uma linha, e o corpo diz para quem mais foi ("Enviado para"). O endereço vem do
 * Supabase Auth; nenhum endereço nem texto da nota vai a log (só ids e códigos); e o aviso nunca lança, para a
 * divergência gravada não se perder por causa do e-mail.
 *
 * Desde 09/12/2026 (unidade de movimento), a linha convertida diz a conta na unidade do pedido ("Na unidade do
 * pedido: 5 un = 25 l", `entryLineConversion`), e o total "Pelo preço do pedido" usa a quantidade convertida. A
 * entrada gravada antes não tem a conversão e sai como antes. */

export const STOCK_ENTRY_DIVERGENCE_KIND = 'obra360.estoque_divergencia';
/** O modelo do Takt Hub que só entrega o e-mail já montado. */
export const STOCK_ENTRY_DIVERGENCE_TEMPLATE = 'obra360.html';
/** Teto do JSON `{ html, text }` (a fila aceita 65536 bytes neste modelo): a mesma folga do relatório semanal. */
export const STOCK_ENTRY_DIVERGENCE_BUDGET = 60_000;
const MAX_HTML = 65_000;
const MAX_TEXT = 20_000;
const MAX_SUBJECT = 200;

/** A chave identifica a tentativa de avisar (o `id` que a tela gera) e a pessoa: tocar duas vezes no botão com o
 * mesmo identificador, ou a rota repetir o aviso, não duplica o e-mail. */
export const stockEntryDivergenceKey = (entryId: string, userId: string) => `${STOCK_ENTRY_DIVERGENCE_KIND}:${entryId}:${userId}`;

/** A visão "Entradas" do Estoque da obra, onde a divergência gravada aparece. */
export const stockEntriesLink = (origin: string, workId: string) =>
  `${origin.replace(/\/+$/, '')}${workPath(workId, 'estoque')}?ver=entradas`;

/** A frase da regra 9, repetida no e-mail para ninguém lançar a nota à mão achando que o Obra 360 já lançou. */
export const STOCK_ENTRY_NOTHING_LAUNCHED =
  'Nada foi lançado no Sienge. A nota só entra no estoque depois que o pedido ou a nota for corrigido e o almoxarife bipar de novo.';

export interface StockEntryDivergenceEmail {
  subject: string;
  html: string;
  text: string;
}

export interface StockEntryDivergenceInput {
  /** A divergência gravada (as linhas com o confronto e as frases de erro de cada uma). */
  record: Pick<
    StockEntryRecord,
    | 'workId'
    | 'nfeKey'
    | 'nfeNumber'
    | 'nfeSeries'
    | 'issueDate'
    | 'supplierCnpj'
    | 'supplierName'
    | 'purchaseOrderIds'
    | 'total'
    | 'lines'
    | 'createdByName'
    | 'createdAt'
  >;
  workName: string;
  origin: string;
  /** Os nomes de todos que recebem: vão na linha "Enviado para". */
  recipients: readonly string[];
  /** O primeiro nome de quem recebe esta cópia. */
  firstName?: string;
}

// ─── Montagem (pura) ────────────────────────────────────────────────────────────────────────────────

/** Rodapé padrão dos e-mails do Obra 360 (o mesmo `RODAPE_OBRA360` do Takt Hub). */
const OBRA360_FOOTER = 'Obra 360 · ATR Incorporadora — mensagem automática, não responda.';
const RULE =
  'Aviso automático da entrada de nota do Estoque (aba 2.5): sai quando o almoxarife toca em "Avisar o Suprimentos" numa nota que não bate com o pedido de compra. Vai para quem tem a obra e a permissão "Aviso de divergência de nota".';

const HEAD = '#0a364d';
const MUTED = '#59738a';
const BAD = { fg: '#9c2525', bg: '#fde9e9', line: '#f2bcbc' };
const WARN = { fg: '#7a5200', bg: '#fff3d6', line: '#f0d48f' };
const GOOD = '#1d6b3a';
const SMALL = `font-size:12px;color:${MUTED}`;
const LAYOUT = 'role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"';

/** Limites de cada texto. A descrição do item da NF-e (xProd) tem até 120 caracteres; a do insumo no Sienge junta
 * detalhe e marca. Os limites seguram um caso fora do normal sem estourar o e-mail. */
const MAX = {
  name: 60,
  firstName: 40,
  work: 80,
  supplier: 80,
  supplierSubject: 60,
  description: 140,
  orderDescription: 180,
  unit: 12,
  conversion: 60,
  issue: 300,
};
const MAX_LISTED_RECIPIENTS = 40;
/** Teto de linhas com erro citadas (com ou sem detalhe) e de linhas que bateram, antes até de medir o tamanho. */
const MAX_FAILING_LISTED = 200;
const MAX_MATCHED_LISTED = 30;

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function clip(text: string | undefined | null, max: number): string {
  const value = (text ?? '').replace(/\s+/g, ' ').trim();
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
/** "a", "a e b", "a, b e c". */
const listPt = (values: readonly string[]) =>
  values.length <= 1 ? (values[0] ?? '') : `${values.slice(0, -1).join(', ')} e ${values[values.length - 1]}`;
/** Só http(s) entra num `href`. */
const safeLink = (link: string) => (/^https?:\/\/\S+$/i.test(link) && link.length <= 600 ? link : undefined);
const bytes = (email: Pick<StockEntryDivergenceEmail, 'html' | 'text'>) =>
  new TextEncoder().encode(JSON.stringify({ html: email.html, text: email.text })).length;

/** O e-mail cabe no modelo `obra360.html` e na fila? */
export const fitsStockEntryDivergenceLimits = (email: StockEntryDivergenceEmail) =>
  email.html.startsWith('<!doctype html') &&
  email.html.length <= MAX_HTML &&
  email.text.length <= MAX_TEXT &&
  email.subject.length <= MAX_SUBJECT &&
  !/[\r\n]/.test(email.subject) &&
  bytes(email) <= STOCK_ENTRY_DIVERGENCE_BUDGET;

const money = formatStockMoney;
const quantity = formatStockQuantity;
/** "25/12/2026"; vazio quando não é data. */
const brDay = (day: string | null) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(day ?? '');
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '';
};
/** "07/12/2026 às 14:32" no horário de Brasília (UTC−3, sem horário de verão, a mesma conta de `stockDay`). */
function brasiliaDateTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const at = new Date(ms - 3 * 3_600_000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(at.getUTCDate())}/${pad(at.getUTCMonth() + 1)}/${at.getUTCFullYear()} às ${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())}`;
}

/** Uma linha da nota já recortada para o e-mail. */
interface Line {
  index: number;
  description: string;
  /** "20 m · R$ 300,77 cada · total R$ 6.015,40". */
  nfe: string;
  /** "Pedido 31474, item 1: Tubo de cobre… · m · R$ 300,77 cada · pendente 20 m", ou o aviso de sem par. */
  order: string;
  /** "5 un = 25 l" quando a quantidade da nota foi levada para a unidade do pedido; senão vazio. */
  conversion: string;
  /** Pedido e item, para o resumo das linhas que bateram. */
  orderRef: string;
  issues: string[];
}

function lineOf(line: StockEntryLine): Line {
  const unit = clip(line.unit, MAX.unit);
  const orderUnit = clip(line.orderUnit, MAX.unit);
  const nfe = `${quantity(line.quantity)}${unit ? ` ${unit}` : ''} · ${money(line.unitNet)} cada · total ${money(line.totalNet)}`;
  const paired = line.purchaseOrderId !== null && line.itemNumber !== null;
  const orderRef = paired ? `pedido ${line.purchaseOrderId}, item ${line.itemNumber}` : '';
  const order = paired
    ? [
        `Pedido ${line.purchaseOrderId}, item ${line.itemNumber}: ${clip(line.orderDescription, MAX.orderDescription) || 'sem descrição'}`,
        orderUnit,
        line.orderNetPrice !== null ? `${money(line.orderNetPrice)} cada` : '',
        line.open !== null ? `pendente ${quantity(line.open)}${orderUnit ? ` ${orderUnit}` : ''}` : '',
        line.pairOrigin === 'manual' ? `par ${PAIR_ORIGIN_LABEL.manual}` : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : 'Sem item do pedido ligado a esta linha.';
  return {
    index: line.index,
    description: clip(line.description, MAX.description) || 'Item sem descrição',
    nfe,
    order,
    conversion: clip(entryLineConversion(line), MAX.conversion),
    orderRef,
    issues: line.issues.map(issue => clip(issue.message, MAX.issue)).filter(Boolean),
  };
}

/** O que sai do e-mail para ele caber, contado para a frase "Resumido para caber no e-mail". */
interface Cut {
  /** Linhas com erro com o detalhe (nota, pedido e erros). */
  detailed: number;
  /** Linhas com erro citadas (as primeiras `detailed` com detalhe, as demais só pela descrição). */
  named: number;
  /** Linhas que bateram citadas no resumo. */
  matched: number;
}

/** Assunto, HTML e texto do e-mail de divergência de uma pessoa. `null` quando nenhuma linha tem erro (não há o que
 * avisar). Se o e-mail não couber no teto da fila, saem primeiro as linhas que bateram, depois o detalhe das linhas
 * com erro além das primeiras e, no limite, as próprias linhas, ficando a contagem; o e-mail diz o que foi resumido e
 * que a visão "Entradas" tem tudo. Puro. */
export function stockEntryDivergenceEmail(input: StockEntryDivergenceInput): StockEntryDivergenceEmail | null {
  const all = input.record.lines.map(line => ({ line, view: lineOf(line) }));
  const failing = all.filter(entry => entry.line.issues.length).map(entry => entry.view);
  const matched = all.filter(entry => !entry.line.issues.length).map(entry => entry.view);
  if (!failing.length) return null;
  const named = Math.min(failing.length, MAX_FAILING_LISTED);
  const build = (cut: Cut) => compose(input, failing, matched, cut);
  const fits = (cut: Cut) => fitsStockEntryDivergenceLimits(build(cut));

  const full: Cut = { detailed: named, named, matched: Math.min(matched.length, MAX_MATCHED_LISTED) };
  if (fits(full)) return build(full);
  // Primeiro menos linhas que bateram; depois menos linhas com o detalhe; por último menos linhas citadas.
  const matchedFit = largestFitting(full.matched - 1, count => fits({ ...full, matched: count }));
  if (matchedFit !== null) return build({ ...full, matched: matchedFit });
  const detailedFit = largestFitting(named - 1, count => fits({ detailed: count, named, matched: 0 }));
  if (detailedFit !== null) return build({ detailed: detailedFit, named, matched: 0 });
  const namedFit = largestFitting(named - 1, count => fits({ detailed: 0, named: count, matched: 0 }));
  return build({ detailed: 0, named: namedFit ?? 0, matched: 0 });
}

/** O maior `k` em [0, max] que passa, por busca binária (o tamanho do e-mail só cresce com `k`); nulo se nem 0 passa.
 * A busca evita montar o e-mail centenas de vezes numa nota de muitos itens. */
function largestFitting(max: number, passes: (count: number) => boolean): number | null {
  if (max < 0 || !passes(0)) return null;
  let low = 0;
  let high = max;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (passes(middle)) low = middle;
    else high = middle - 1;
  }
  return low;
}

function compose(
  input: StockEntryDivergenceInput,
  failing: readonly Line[],
  matched: readonly Line[],
  cut: Cut,
): StockEntryDivergenceEmail {
  const { record } = input;
  const work = clip(input.workName, MAX.work);
  const supplierName = clip(record.supplierName, MAX.supplier);
  const cnpj = record.supplierCnpj ? formatCnpj(record.supplierCnpj) : '';
  const supplierShort = clip(record.supplierName, MAX.supplierSubject) || (cnpj ? `CNPJ ${cnpj}` : 'fornecedor sem nome');
  const firstName = clip(input.firstName, MAX.firstName);
  const who = clip(record.createdByName, MAX.name) || 'O almoxarife';
  const when = brasiliaDateTime(record.createdAt);
  const orders = record.purchaseOrderIds.map(String);
  const link = safeLink(stockEntriesLink(input.origin, record.workId));
  const totalLines = record.lines.length;

  const subject = `Nota ${record.nfeNumber} de ${supplierShort} ${
    orders.length ? `não bate com ${orders.length === 1 ? 'o pedido' : 'os pedidos'} ${listPt(orders)}` : 'sem pedido de compra ligado'
  }${work ? ` (${work})` : ''}`
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, MAX_SUBJECT);
  const greeting = firstName ? `Olá, ${firstName}.` : 'Olá.';
  const lead = `${who} bipou a nota abaixo na entrada de nota do Estoque e tocou em "Avisar o Suprimentos": ${plural(
    failing.length,
    'linha',
    'linhas',
  )} de ${totalLines} não ${failing.length === 1 ? 'bate' : 'batem'} com o pedido de compra.`;

  const facts: [string, string][] = [
    ['Obra', work || '—'],
    ['Fornecedor', [supplierName, cnpj ? `CNPJ ${cnpj}` : ''].filter(Boolean).join(' · ') || '—'],
    ['Nota', `nº ${record.nfeNumber}, série ${record.nfeSeries}`],
    ['Emissão', brDay(record.issueDate) || '—'],
    ['Chave', record.nfeKey || '—'],
    [orders.length > 1 ? 'Pedidos' : 'Pedido', orders.length ? listPt(orders) : 'nenhum marcado'],
    ['Bipada por', `${who}${when ? ` em ${when}` : ''}`],
  ];

  // Totais: a nota inteira e, só nas linhas com par, a mesma quantidade pelo preço do pedido (na unidade do pedido,
  // quando a linha foi convertida: 5 un = 25 l vale 25 × o preço do litro).
  const pairedLines = record.lines.filter(line => line.orderNetPrice !== null);
  const unpaired = record.lines.length - pairedLines.length;
  const orderTotal = roundMoney(
    pairedLines.reduce((sum, line) => sum + (line.orderQuantity ?? line.quantity) * (line.orderNetPrice ?? 0), 0),
  );
  const pairedNfe = roundMoney(pairedLines.reduce((sum, line) => sum + line.totalNet, 0));
  const difference = roundMoney(pairedNfe - orderTotal);
  const totals: [string, string][] = [['Itens da nota', money(record.total)]];
  if (pairedLines.length) {
    totals.push(
      [`Pelo preço do pedido${unpaired ? ` (sem ${plural(unpaired, 'linha sem par', 'linhas sem par')})` : ''}`, money(orderTotal)],
      [
        'Diferença nas linhas com par',
        Math.abs(difference) < 0.005 ? 'nenhuma' : `${money(Math.abs(difference))} a ${difference > 0 ? 'mais' : 'menos'} na nota`,
      ],
    );
  }

  const detailed = failing.slice(0, cut.detailed);
  const byName = failing.slice(cut.detailed, Math.max(cut.detailed, cut.named));
  const unlisted = failing.length - detailed.length - byName.length;
  const matchedListed = matched.slice(0, cut.matched);
  const matchedLeft = matched.length - matchedListed.length;
  const lost = [
    byName.length ? `${plural(byName.length, 'linha com erro', 'linhas com erro')} sem o detalhe` : '',
    unlisted > 0 ? `${plural(unlisted, 'linha com erro', 'linhas com erro')} de fora` : '',
  ].filter(Boolean);
  const cutText = lost.length ? `Resumido para caber no e-mail: ${listPt(lost)}. A visão Entradas do Estoque tem tudo.` : '';
  const listed = input.recipients
    .slice(0, MAX_LISTED_RECIPIENTS)
    .map(name => clip(name, MAX.name))
    .filter(Boolean);
  const extra = input.recipients.length - listed.length;
  const sentTo = listed.length ? `Enviado para: ${listPt(listed)}${extra > 0 ? ` e mais ${plural(extra, 'pessoa', 'pessoas')}` : ''}.` : '';
  const matchedTitle = `Bateram com o pedido: ${plural(matched.length, 'linha', 'linhas')}`;
  const matchedRow = (line: Line) =>
    `Item ${line.index}: ${line.description}${line.orderRef ? ` → ${line.orderRef}` : ''}${line.conversion ? ` (${line.conversion})` : ''}`;
  const matchedMore = matchedLeft > 0 ? `${matchedListed.length ? 'E mais' : 'São'} ${plural(matchedLeft, 'linha', 'linhas')}.` : '';

  // HTML
  const factRows = (rows: readonly [string, string][]) =>
    rows
      .map(
        ([label, value]) =>
          `<tr valign="top" style="border-bottom:1px solid #eef2f5"><td style="padding-left:0;white-space:nowrap;width:1%;${SMALL}">${esc(label)}</td><td><b>${esc(value)}</b></td></tr>`,
      )
      .join('\n');
  const html: string[] = [
    `<p style="margin:0 0 12px">${esc(greeting)}</p>`,
    `<p style="margin:0 0 16px">${esc(lead)}</p>`,
    `<table width="100%" cellspacing="0" cellpadding="5" border="0" style="border-collapse:collapse;font-size:14px;margin:0 0 4px">${factRows(facts)}</table>`,
    `<table ${LAYOUT} style="margin:20px 0 6px"><tr><td style="padding:10px 12px;background:${BAD.bg};border:1px solid ${BAD.line};border-radius:10px;color:${BAD.fg}"><div style="font-size:11px;letter-spacing:.05em;text-transform:uppercase;font-weight:700">Não bate com o pedido</div><div style="font-size:15px;font-weight:700">${esc(
      plural(failing.length, 'linha com erro', 'linhas com erro'),
    )}</div></td></tr></table>`,
  ];
  if (detailed.length) {
    html.push(
      `<table width="100%" cellspacing="0" cellpadding="6" border="0" style="border-collapse:collapse;font-size:13px;line-height:1.4">${detailed
        .map(line => `<tr valign="top" style="border-bottom:1px solid #eef2f5">${failingHtml(line)}</tr>`)
        .join('\n')}</table>`,
    );
  }
  if (byName.length) {
    html.push(
      `<p style="margin:14px 0 6px;font-weight:700;color:${BAD.fg}">${esc(detailed.length ? 'Também com erro:' : 'Linhas com erro:')}</p>`,
      `<ul style="margin:0;padding:0 0 0 18px;font-size:14px">${byName.map(line => `<li style="margin:0 0 4px">${esc(`Item ${line.index}: ${line.description}`)}</li>`).join('\n')}</ul>`,
    );
  }
  if (matched.length) {
    html.push(`<p style="margin:20px 0 6px;font-weight:700;color:${GOOD}">${esc(matchedTitle)}</p>`);
    if (matchedListed.length)
      html.push(
        `<ul style="margin:0;padding:0 0 0 18px;font-size:13px;color:#0d1f2b">${matchedListed.map(line => `<li style="margin:0 0 3px">${esc(matchedRow(line))}</li>`).join('\n')}</ul>`,
      );
    if (matchedMore) html.push(`<p style="margin:4px 0 0;${SMALL}">${esc(matchedMore)}</p>`);
  }
  html.push(
    `<p style="margin:20px 0 6px;font-weight:700">Totais</p>`,
    `<table width="100%" cellspacing="0" cellpadding="5" border="0" style="border-collapse:collapse;font-size:14px">${factRows(totals)}</table>`,
    `<table ${LAYOUT} style="margin:22px 0 0"><tr><td style="padding:12px 14px;background:${WARN.bg};border:1px solid ${WARN.line};border-radius:10px;color:${WARN.fg};font-size:14px">${esc(STOCK_ENTRY_NOTHING_LAUNCHED)}</td></tr></table>`,
  );
  if (link) {
    html.push(
      `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:18px 0 0"><tr><td style="background:${HEAD};border-radius:10px"><a href="${esc(link)}" style="display:inline-block;padding:10px 18px;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600">Abrir as entradas do Estoque</a></td></tr></table>`,
    );
  }
  if (cutText) html.push(`<p style="margin:16px 0 0;${SMALL}">${esc(cutText)}</p>`);
  if (sentTo) html.push(`<p style="margin:${cutText ? 8 : 20}px 0 0;font-size:13px;color:#0d1f2b">${esc(sentTo)}</p>`);
  html.push(`<p style="margin:8px 0 0;${SMALL}">${esc(RULE)}</p>`);

  // Texto
  const text: string[] = [greeting, '', lead, '', ...facts.map(([label, value]) => `${label}: ${value}`), ''];
  text.push(`NÃO BATE COM O PEDIDO: ${plural(failing.length, 'LINHA COM ERRO', 'LINHAS COM ERRO')}`);
  for (const line of detailed) text.push(...failingText(line));
  if (byName.length)
    text.push(
      detailed.length ? 'Também com erro:' : 'Linhas com erro:',
      ...byName.map(line => `- Item ${line.index}: ${line.description}`),
    );
  text.push('');
  if (matched.length) {
    text.push(matchedTitle.toUpperCase(), ...matchedListed.map(line => `- ${matchedRow(line)}`));
    if (matchedMore) text.push(matchedMore);
    text.push('');
  }
  text.push('TOTAIS', ...totals.map(([label, value]) => `${label}: ${value}`), '', STOCK_ENTRY_NOTHING_LAUNCHED, '');
  if (link) text.push(`Abrir as entradas do Estoque: ${link}`, '');
  if (cutText) text.push(cutText, '');
  if (sentTo) text.push(sentTo, '');
  text.push(RULE, '', OBRA360_FOOTER);

  return { subject, html: frameHtml(subject, html.join('\n')), text: text.join('\n') };
}

function failingHtml(line: Line): string {
  const issues = line.issues.length
    ? `<ul style="margin:4px 0 0;padding:0 0 0 18px;color:${BAD.fg}">${line.issues.map(issue => `<li style="margin:0 0 2px">${esc(issue)}</li>`).join('')}</ul>`
    : '';
  const conversion = line.conversion ? `<br><span style="${SMALL}">${esc(`Na unidade do pedido: ${line.conversion}`)}</span>` : '';
  return `<td style="padding-left:0;white-space:nowrap;width:1%;${SMALL}">${esc(`Item ${line.index}`)}</td><td><b>${esc(line.description)}</b><br><span style="${SMALL}">${esc(
    `Nota: ${line.nfe}`,
  )}</span><br><span style="${SMALL}">${esc(line.order)}</span>${conversion}${issues}</td>`;
}

function failingText(line: Line): string[] {
  return [
    `- Item ${line.index} da nota: ${line.description}`,
    `  Nota: ${line.nfe}`,
    `  ${line.order}`,
    ...(line.conversion ? [`  Na unidade do pedido: ${line.conversion}`] : []),
    ...line.issues.map(issue => `  ! ${issue}`),
  ];
}

/** Moldura do Obra 360 (a mesma do Takt Hub, do relatório semanal e do embargo: faixa azul-escura, listra, rodapé
 * padrão), em 600 px. Tabelas para o layout e estilo inline em tudo, para o Gmail, o Outlook e o Apple Mail
 * desenharem igual. */
function frameHtml(subject: string, body: string): string {
  return `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f7f9">
<table ${LAYOUT} style="background:#f4f7f9">
<tr><td align="center" style="padding:24px 12px">
<table ${LAYOUT} style="max-width:600px;background:#ffffff;border:1px solid #dde6ed;border-radius:16px;overflow:hidden;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#0d1f2b">
<tr><td style="background:${HEAD};padding:18px 24px;color:#ffffff;font-size:18px;font-weight:700">Obra 360<span style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#8cc6e4;font-weight:600">&nbsp;· Estoque · Entrada de nota</span></td></tr>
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

/** Perfis com a obra (`work_ids`, a mesma regra de acesso das rotas) e a permissão "Aviso de divergência de nota",
 * em ordem de nome. */
export async function listStockEntryDivergenceRecipients(client: SupabaseClient, workId: string): Promise<{ id: string; name: string }[]> {
  const { data, error } = await client
    .from('profiles')
    .select('id, name')
    .contains('module_access', [STOCK_ENTRY_NOTICE_PERMISSION])
    .contains('work_ids', [workId]);
  if (error) throw new Error(`Falha ao ler quem recebe o aviso de divergência de nota (${error.code ?? 'sem código'}).`);
  return ((data ?? []) as { id: string; name: string | null }[])
    .map(row => ({ id: row.id, name: row.name ?? '' }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

async function enqueue(client: SupabaseClient, email: StockEntryDivergenceEmail, entryId: string, recipientId: string): Promise<void> {
  const user = await client.auth.admin.getUserById(recipientId);
  const address = user.data?.user?.email;
  // Só o código: a mensagem do Auth ou do Postgres pode citar o endereço, e ele não vai a log.
  if (user.error || !address) throw new Error(`Destinatário sem e-mail no Supabase Auth (${user.error?.code ?? 'sem endereço'}).`);
  const { error } = await client.schema('takt').rpc('email_enqueue', {
    p_kind: STOCK_ENTRY_DIVERGENCE_TEMPLATE,
    p_to_email: address,
    p_subject: email.subject,
    p_idempotency_key: stockEntryDivergenceKey(entryId, recipientId),
    p_payload: { html: email.html, text: email.text },
    p_template: STOCK_ENTRY_DIVERGENCE_TEMPLATE,
    p_to_user_id: recipientId,
    p_available_at: null,
  });
  if (error) throw new Error(`Falha ao enfileirar e-mail (${error.code ?? 'sem código'}).`);
}

/** Avisa por e-mail o Suprimentos e o engenheiro da obra (quem tem a obra e a permissão "Aviso de divergência de
 * nota") de uma entrada divergente já gravada, um e-mail por pessoa. Nunca lança: cada falha vira uma linha de log
 * só com ids e códigos (nem endereço nem texto da nota). Devolve quantos e-mails entraram na fila (`notified`) e
 * para quantas pessoas se tentou (`recipients`); sem ninguém marcado, `{ notified: 0, recipients: 0 }`, e a tela
 * diz que ninguém recebe o aviso. `deps.client` existe para os testes trocarem o banco; a rota não o passa. */
export async function notifyStockEntryDivergence(
  input: {
    record: StockEntryRecord;
    workName: string;
    origin: string;
    route: string;
  },
  deps: { client?: SupabaseClient } = {},
): Promise<{ notified: number; recipients: number }> {
  const { record } = input;
  const route = `${input.route} (e-mail de divergência da nota)`;
  try {
    if (!record.lines.some(line => line.issues.length)) return { notified: 0, recipients: 0 };
    const client = deps.client ?? getServiceClient();
    const recipients = await listStockEntryDivergenceRecipients(client, record.workId);
    if (!recipients.length) return { notified: 0, recipients: 0 };
    const names = recipients.map(person => person.name).filter(Boolean);
    const results = await Promise.allSettled(
      recipients.map(async person => {
        const email = stockEntryDivergenceEmail({
          record,
          workName: input.workName,
          origin: input.origin,
          recipients: names,
          firstName: person.name.trim().split(/\s+/)[0],
        });
        if (!email || !fitsStockEntryDivergenceLimits(email)) throw new Error('E-mail de divergência da nota fora do limite da fila.');
        await enqueue(client, email, record.id, person.id);
      }),
    );
    results.forEach((result, at) => {
      if (result.status === 'rejected')
        logRouteError(route, result.reason, { workId: record.workId, entryId: record.id, toUserId: recipients[at].id });
    });
    return { notified: results.filter(result => result.status === 'fulfilled').length, recipients: recipients.length };
  } catch (error) {
    logRouteError(route, error, { workId: record.workId, entryId: record.id });
    return { notified: 0, recipients: 0 };
  }
}
