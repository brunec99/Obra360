import type { LocalDate } from './entities';
import {
  WEEKLY_REPORT_BUDGET,
  type RenderedEmail,
  type ReportCard,
  type ReportCell,
  type ReportRoutineRow,
  type ReportSection,
  type ReportTone,
  type WeeklyReport,
  type WeeklyReportRenderOptions,
} from './weekly-report-types';
import { joinList, WEEKLY_VERDICT_LABEL, type WeeklyCell, type WeeklyVerdict } from './weekly-summary';

/** Relatório semanal por e-mail (01/12/2026, modelo aprovado "Relatório semanal do Obra 360", regra 13): o desenho
 * do e-mail inteiro, em HTML e em texto. O Obra 360 monta e grava na fila própria (`outbound_emails`); quem entrega é
 * o fluxo do n8n da ATR, pela caixa aplicativo@ (até 11/12/2026, o Takt Hub, pelo modelo `obra360.html`). Mesma
 * linguagem visual da moldura do Obra 360 que o Takt Hub usava (`molduraObra360`: faixa azul-escura, listra, rodapé
 * padrão), em 680 px. Para o Gmail (web e apps), o Outlook e o Apple Mail desenharem igual: tabelas
 * para o layout, estilo inline em tudo, nenhuma largura fixa além da moldura e todo texto escapado. Puro: recebe o
 * relatório pronto (`buildWeeklyReport`) e não decide número, cor nem ordem.
 *
 * Teto: o JSON de `{ html, text }` cabe em `WEEKLY_REPORT_BUDGET`. Se não couber, o e-mail encolhe nesta ordem:
 * 1) sai a seção de uso do sistema; 2) saem as linhas de detalhe das tabelas de indicadores; 3) a lista de atenção
 * fica com os 3 primeiros pontos; 4) saem os detalhes de "Quem cumpriu a semana"; 5) os selos viram texto colorido e
 * os nomes das obras são encurtados; 6) por último, cada tabela fica com as primeiras obras ("E mais N obras no
 * Dashboard geral."). Quando encolhe, o e-mail diz o que ficou de fora. */

export const renderedBytes = (email: Pick<RenderedEmail, 'html' | 'text'>) =>
  new TextEncoder().encode(JSON.stringify({ html: email.html, text: email.text })).length;

/** Rodapé padrão dos e-mails do Obra 360 (o mesmo `RODAPE_OBRA360` dos modelos do Takt Hub, que entregava até
 * 11/12/2026). */
const OBRA360_FOOTER = 'Obra 360 · ATR Incorporadora — mensagem automática, não responda.';

// ─── Cores e estilos (strings reaproveitadas: o tamanho do e-mail conta) ───────────────────────────

const MUTED = '#59738a';
const HEAD = '#0a364d';
/** Cor do número e do detalhe; `neutral` fica com a cor padrão (texto escuro no número, cinza no detalhe). */
const TONE_COLOR: Record<ReportTone, string> = { ok: '#17602f', warn: '#7a5200', bad: '#9c2525', neutral: '' };

/** Selos de "Quem cumpriu a semana", com as cores do modelo aprovado: sempre texto e cor, nunca só cor. */
type PillKind = 'ok' | 'part' | 'bad' | 'none' | 'off';
const PILL_KIND: Record<WeeklyVerdict, PillKind> = { c: 'ok', p: 'part', n: 'bad', a: 'bad', z: 'bad', s: 'none', i: 'none', u: 'off' };
const PILL_COLORS: Record<PillKind, { fg: string; bg: string; line: string }> = {
  ok: { fg: '#17602f', bg: '#e2f3e7', line: '#b7dfc3' },
  part: { fg: '#7a5200', bg: '#fff3d6', line: '#f0d48f' },
  bad: { fg: '#9c2525', bg: '#fde9e9', line: '#f2bcbc' },
  none: { fg: '#4f6577', bg: '#eef2f5', line: '#d3dde5' },
  off: { fg: MUTED, bg: '#ffffff', line: '#dde6ed' },
};
const PILL_STYLE = Object.fromEntries(
  Object.entries(PILL_COLORS).map(([kind, c]) => [
    kind,
    `padding:1px 8px;border-radius:9px;font-size:12px;color:${c.fg};background:${c.bg};border:1px solid ${c.line}${kind === 'off' ? ';font-weight:600' : ''}`,
  ]),
) as Record<PillKind, string>;

/** Tabelas de dados: o respiro vem do `cellpadding` (6 px em volta, a obra encostada à esquerda) e as linhas
 * divisórias e o estilo do cabeçalho ficam na linha (`tr`), não em cada célula, para caberem mais obras no teto. */
const DATA_TABLE = `<table width="100%" cellspacing="0" cellpadding="6" border="0" style="border-collapse:collapse;font-size:13px;line-height:1.35">`;
const HEAD_ROW = `<tr valign="bottom" style="font-size:11px;letter-spacing:.05em;text-transform:uppercase;color:${MUTED};border-bottom:1px solid #dde6ed">`;
const BODY_ROW = '<tr valign="top" style="border-bottom:1px solid #eef2f5">';
const WORK_CELL = '<td style="padding-left:0;white-space:nowrap">';
const DETAIL = `font-size:11.5px;color:${MUTED}`;
const SMALL = `font-size:12px;color:${MUTED}`;
const LAYOUT = 'role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"';

// ─── Textos ─────────────────────────────────────────────────────────────────────────────────────────

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
/** Texto curto que não deve quebrar no meio ("6 atrasadas", "−4,8 p.p.", "Não cumpriu"). */
const keep = (text: string) => esc(text).replace(/ /g, '&nbsp;');
const KEEP_MAX = 18;
const clip = (text: string | undefined, max: number) => {
  const value = (text ?? '').replace(/\s+/g, ' ').trim();
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
};
const dayMonth = (date: LocalDate) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
/** Os links chegam validados; a conferência aqui só garante que nada além de https entra num `href`. */
const httpsLink = (link: string | undefined) => (link && /^https:\/\/\S+$/i.test(link) && link.length <= 600 ? link : undefined);

/** Limites de cada texto, para um relatório fora do normal não estourar o e-mail. */
const MAX = { name: 80, shortName: 32, main: 60, detail: 140, footnote: 400, footnotes: 6, attention: 260, sentence: 700, header: 40 };
const footnotesOf = (section: ReportSection) => section.footnotes.slice(0, MAX.footnotes).map(note => clip(note, MAX.footnote));

// ─── Encolhimento ───────────────────────────────────────────────────────────────────────────────────

interface Fit {
  usage: boolean;
  sectionDetails: boolean;
  attentionMax: number;
  routineDetails: boolean;
  /** Selos só com a cor do texto e nomes de obra encurtados. */
  compact: boolean;
  /** Linhas por tabela. */
  maxRows: number;
}
const FULL_FIT: Fit = {
  usage: true,
  sectionDetails: true,
  attentionMax: 8,
  routineDetails: true,
  compact: false,
  maxRows: Number.POSITIVE_INFINITY,
};
/** Passos cumulativos, na ordem do cabeçalho; o corte de linhas vem depois, por busca binária. */
const SHRINK_STEPS: Partial<Fit>[] = [
  { usage: false },
  { sectionDetails: false },
  { attentionMax: 3 },
  { routineDetails: false },
  { compact: true },
];

/** O e-mail do relatório: HTML, texto e assunto, dentro do teto (ver o cabeçalho para a ordem do encolhimento). */
export function renderWeeklyReport(report: WeeklyReport, options: WeeklyReportRenderOptions = {}): RenderedEmail {
  let fit = FULL_FIT;
  let email = compose(report, options, fit);
  for (const step of SHRINK_STEPS) {
    if (renderedBytes(email) <= WEEKLY_REPORT_BUDGET) return email;
    fit = { ...fit, ...step };
    email = compose(report, options, fit);
  }
  if (renderedBytes(email) <= WEEKLY_REPORT_BUDGET) return email;
  // Último recurso: o maior número de linhas por tabela que cabe.
  const most = Math.max(report.routine.rows.length, ...report.sections.map(section => section.rows.length));
  let best = compose(report, options, { ...fit, maxRows: 0 });
  let low = 1;
  let high = most - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const candidate = compose(report, options, { ...fit, maxRows: middle });
    if (renderedBytes(candidate) <= WEEKLY_REPORT_BUDGET) {
      best = candidate;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return best;
}

// ─── Montagem ───────────────────────────────────────────────────────────────────────────────────────

const ROUTINE_COLUMNS = ['Planejamento', 'Histograma', 'Produtividade', 'Diário de obra'] as const;
const routineCells = (row: ReportRoutineRow): WeeklyCell[] => [row.planning, row.headcount, row.production, row.diary];
const verdictLabel = (cell: WeeklyCell) => WEEKLY_VERDICT_LABEL[cell.verdict] ?? WEEKLY_VERDICT_LABEL.i;
const moreRows = (count: number) => `E mais ${plural(count, 'obra', 'obras')} no Dashboard geral.`;

function compose(report: WeeklyReport, options: WeeklyReportRenderOptions, fit: Fit): RenderedEmail {
  const firstName = clip(options.firstName, 40);
  const greeting = firstName ? `Bom dia, ${firstName}.` : 'Bom dia.';
  const sentence = clip(report.sentence, MAX.sentence);
  const name = (work: string) => clip(work, fit.compact ? MAX.shortName : MAX.name) || 'Obra';
  const namesCut =
    fit.compact &&
    [...report.routine.rows, ...report.sections.flatMap(s => s.rows)].some(row => clip(row.work, MAX.name).length > MAX.shortName);

  // Até seis tabelas: Prazo, Controles de obra, Entradas de nota (desde 07/12/2026, só com obra que registrou
  // entrada na semana), Suprimentos (desde 15/12/2026, no lugar das Compras previstas de 09/12; só com
  // contratação no cronograma), SST e Uso do sistema.
  const sections = report.sections.filter(section => fit.usage || section.key !== 'uso').slice(0, 6);
  const routineRows = report.routine.rows.slice(0, fit.maxRows);
  const routineMore = report.routine.rows.length - routineRows.length;
  const attention = report.attention.map(item => clip(item, MAX.attention)).filter(Boolean);
  const attentionShown = attention.slice(0, Math.min(8, fit.attentionMax));
  const dashboardLink = httpsLink(options.dashboardLink);
  const pdfLink = httpsLink(options.pdfLink);
  const rowsCut = Number.isFinite(fit.maxRows) && (routineMore > 0 || sections.some(section => section.rows.length > fit.maxRows));

  const footer = `${options.manual ? 'Relatório pedido pelo botão do Dashboard geral' : 'Relatório automático de sábado'}, semana de segunda ${dayMonth(
    report.week,
  )} a sexta ${dayMonth(report.friday)}, com o que estava lançado ${
    options.manual ? 'na hora do pedido' : 'até sábado às 08:00'
  }. Feriado nacional não conta como dia útil. d.u. = dias úteis; p.p. = pontos percentuais.`;
  const lost = [
    !fit.usage && report.sections.some(section => section.key === 'uso') ? 'sem a seção de uso do sistema' : '',
    (!fit.sectionDetails && sections.some(section => section.rows.some(row => row.cells.some(cell => cell.detail)))) ||
    (!fit.routineDetails && report.routine.rows.some(row => routineCells(row).some(cell => cell.detail)))
      ? 'sem as linhas de detalhe das tabelas'
      : '',
    attention.length > attentionShown.length ? `com ${attentionShown.length} dos ${attention.length} pontos de atenção` : '',
    namesCut ? 'com os nomes das obras encurtados' : '',
    rowsCut
      ? fit.maxRows
        ? `com as primeiras ${plural(fit.maxRows, 'obra', 'obras')} de cada tabela`
        : 'sem as tabelas obra por obra'
      : '',
  ].filter(Boolean);
  const shrunk = lost.length ? `Resumido para caber no e-mail: ${joinList(lost)}. O Dashboard geral tem tudo.` : '';

  // HTML
  const html: string[] = [
    `<p style="margin:0 0 12px">${esc(greeting)}</p>`,
    sentence ? `<p style="margin:0 0 16px">${esc(sentence)}</p>` : '',
    cardsHtml(report.cards.slice(0, 8)),
  ];
  if (routineRows.length) {
    html.push(
      titleHtml('Quem cumpriu a semana', 'Não usa não reprova'),
      tableHtml(
        ['Obra', ...ROUTINE_COLUMNS],
        routineRows.map(row =>
          rowHtml(
            name(row.work),
            routineCells(row).map(cell => verdictHtml(cell, fit)),
          ),
        ),
      ),
      routineMore ? `<p style="margin:6px 0 0;${SMALL}">${esc(moreRows(routineMore))}</p>` : '',
    );
  }
  for (const section of sections) html.push(sectionHtml(section, fit, name));
  if (attentionShown.length) {
    html.push(
      titleHtml('O que mais pede atenção'),
      `<ul style="margin:0;padding:0 0 0 18px;font-size:14px">${attentionShown.map(item => `<li style="margin:0 0 5px">${esc(item)}</li>`).join('\n')}</ul>`,
    );
  }
  const buttons = buttonsHtml(dashboardLink, pdfLink);
  const top = buttons ? 0 : 22;
  html.push(
    buttons,
    shrunk ? `<p style="margin:${top}px 0 8px;${SMALL}">${esc(shrunk)}</p>` : '',
    `<p style="margin:${shrunk ? 0 : top}px 0 0;${SMALL}">${esc(footer)}</p>`,
  );

  // Texto
  const text: string[] = [greeting, ''];
  if (sentence) text.push(sentence, '');
  if (report.cards.length) {
    text.push(
      'NÚMEROS DA SEMANA',
      ...report.cards
        .slice(0, 8)
        .map(
          card =>
            `- ${clip(card.label, 40)}: ${[clip(card.value, 20), clip(card.delta?.text, 24), clip(card.detail, 80)].filter(Boolean).join(' · ')}`,
        ),
      '',
    );
  }
  if (routineRows.length) {
    text.push(
      'QUEM CUMPRIU A SEMANA (não usa não reprova)',
      ...routineRows.map(row => {
        const cells = routineCells(row).map((cell, index) => {
          const detail = fit.routineDetails ? clip(cell.detail, MAX.detail) : '';
          return `${ROUTINE_COLUMNS[index]}: ${verdictLabel(cell)}${detail ? ` (${detail})` : ''}`;
        });
        return `- ${name(row.work)}${row.all ? ' (cumpriu tudo)' : ''}: ${cells.join('; ')}`;
      }),
      ...(routineMore ? [moreRows(routineMore)] : []),
      '',
    );
  }
  for (const section of sections) text.push(...sectionText(section, fit, name), '');
  if (attentionShown.length) text.push('O QUE MAIS PEDE ATENÇÃO', ...attentionShown.map(item => `- ${item}`), '');
  if (dashboardLink) text.push(`Abrir o Dashboard geral nesta semana: ${dashboardLink}`);
  if (pdfLink) text.push(`Abrir o PDF da semana: ${pdfLink}`);
  if (dashboardLink || pdfLink) text.push('');
  if (shrunk) text.push(shrunk, '');
  text.push(footer, '', OBRA360_FOOTER);

  return { subject: report.subject, html: frameHtml(report.subject, html.filter(Boolean).join('\n')), text: text.join('\n') };
}

/** Moldura do Obra 360 (a mesma `molduraObra360(…, "Relatório semanal", 680)` do Takt Hub, de quando ele entregava,
 * com as medidas do modelo aprovado: corpo 15 px e margens de 24 px). */
function frameHtml(subject: string, body: string): string {
  return `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f7f9">
<table ${LAYOUT} style="background:#f4f7f9">
<tr><td align="center" style="padding:24px 12px">
<table ${LAYOUT} style="max-width:680px;background:#ffffff;border:1px solid #dde6ed;border-radius:16px;overflow:hidden;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#0d1f2b">
<tr><td style="background:${HEAD};padding:18px 24px;color:#ffffff;font-size:18px;font-weight:700">Obra 360<span style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#8cc6e4;font-weight:600">&nbsp;· Relatório semanal</span></td></tr>
<tr><td style="height:4px;background:#56a9d4;font-size:0;line-height:0">&nbsp;</td></tr>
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

/** Os cartões, 4 por linha (o e-mail não tem como empilhar 2 a 2 só com estilo inline). Bordas nas células, com
 * colunas e linhas de respiro, para os quatro cartões de uma linha terem a mesma altura. */
function cardsHtml(cards: readonly ReportCard[]): string {
  if (!cards.length) return '';
  const rows: string[] = [];
  for (let start = 0; start < cards.length; start += 4) {
    const group = cards.slice(start, start + 4);
    const cells = [0, 1, 2, 3].map(index => (group[index] ? cardHtml(group[index]) : '<td width="25%"></td>'));
    if (start) rows.push('<tr><td colspan="7" height="8" style="font-size:0;line-height:0">&nbsp;</td></tr>');
    rows.push(`<tr>${cells.join('<td width="8"></td>\n')}</tr>`);
  }
  return `<table ${LAYOUT} style="margin:0 0 4px">\n${rows.join('\n')}\n</table>`;
}

function cardHtml(card: ReportCard): string {
  const delta = card.delta?.text
    ? `<span style="color:${card.delta.good ? TONE_COLOR.ok : TONE_COLOR.bad}">${keep(clip(card.delta.text, 24))}</span>`
    : '';
  const detail = [delta, esc(clip(card.detail, 80))].filter(Boolean).join(' · ');
  return `<td width="25%" valign="top" style="border:1px solid #dde6ed;border-radius:10px;padding:9px 11px"><div style="font-size:12px;font-weight:600;line-height:1.35;color:${MUTED}">${esc(
    clip(card.label, 40),
  )}</div><div style="font-size:21px;font-weight:700;line-height:1.25">${esc(clip(card.value, 20))}</div>${
    detail ? `<div style="font-size:11px;line-height:1.35;color:${MUTED}">${detail}</div>` : ''
  }</td>`;
}

/** Título de bloco em versalete azul, com a nota pequena à direita. */
function titleHtml(title: string, note?: string): string {
  return `<table ${LAYOUT} style="margin:24px 0 6px"><tr><td style="font-size:12px;letter-spacing:.06em;text-transform:uppercase;font-weight:700;color:#135a82">${esc(
    clip(title, 60),
  )}</td>${note ? `<td align="right" style="padding-left:8px;${SMALL}">${esc(clip(note, 80))}</td>` : ''}</tr></table>`;
}

/** Tabela de dados: a primeira coluna (obra) em negrito sem quebra, uma célula por linha de código (linhas curtas
 * no corpo do e-mail). */
function tableHtml(columns: readonly string[], rows: readonly string[]): string {
  const head = columns
    .map((column, index) => `<th align="left" style="padding:0 6px 6px${index ? '' : ' 0'}">${esc(clip(column, MAX.header))}</th>`)
    .join('');
  return `${DATA_TABLE}\n${HEAD_ROW}${head}</tr>\n${rows.join('\n')}\n</table>`;
}

const rowHtml = (work: string, cells: readonly string[]) =>
  `${BODY_ROW}${WORK_CELL}<b>${esc(work)}</b></td>\n${cells.map(cell => `<td>${cell}</td>`).join('\n')}</tr>`;

function verdictHtml(cell: WeeklyCell, fit: Fit): string {
  const kind = PILL_KIND[cell.verdict] ?? 'none';
  const label = keep(verdictLabel(cell));
  const pill = fit.compact ? `<b style="color:${PILL_COLORS[kind].fg}">${label}</b>` : `<b style="${PILL_STYLE[kind]}">${label}</b>`;
  const detail = fit.routineDetails ? clip(cell.detail, MAX.detail) : '';
  return detail ? `${pill}<br><span style="${DETAIL}">${esc(detail)}</span>` : pill;
}

/** Número principal (negrito, sem quebra quando curto) e a linha de detalhe; na seção de uso, sem negrito, como no
 * modelo. */
function cellHtml(cell: ReportCell, fit: Fit, plain: boolean): string {
  const main = clip(cell.main, MAX.main) || '—';
  const mainText = main.length <= KEEP_MAX ? keep(main) : esc(main);
  const color = TONE_COLOR[cell.tone ?? 'neutral'];
  const tag = plain ? 'span' : 'b';
  const mainHtml = color ? `<${tag} style="color:${color}">${mainText}</${tag}>` : plain ? mainText : `<b>${mainText}</b>`;
  const detail = fit.sectionDetails ? clip(cell.detail, MAX.detail) : '';
  if (!detail) return mainHtml;
  const detailColor = TONE_COLOR[cell.detailTone ?? 'neutral'];
  return `${mainHtml}<br><span style="${detailColor ? `font-size:11.5px;color:${detailColor}` : DETAIL}">${esc(detail)}</span>`;
}

function sectionHtml(section: ReportSection, fit: Fit, name: (work: string) => string): string {
  const columns = section.columns.slice(0, 4);
  const rows = section.rows.slice(0, fit.maxRows);
  const footnotes = [...footnotesOf(section), section.rows.length > rows.length ? moreRows(section.rows.length - rows.length) : '']
    .filter(Boolean)
    .map(esc);
  return [
    titleHtml(section.title, section.note),
    rows.length
      ? tableHtml(
          ['Obra', ...columns],
          rows.map(row =>
            rowHtml(
              name(row.work),
              columns.map((_, index) => cellHtml(row.cells[index] ?? { main: '—' }, fit, section.key === 'uso')),
            ),
          ),
        )
      : '',
    footnotes.length ? `<p style="margin:6px 0 0;${SMALL}">${footnotes.join(' ')}</p>` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function sectionText(section: ReportSection, fit: Fit, name: (work: string) => string): string[] {
  const columns = section.columns.slice(0, 4);
  const rows = section.rows.slice(0, fit.maxRows);
  const note = clip(section.note, 80);
  return [
    `${clip(section.title, 60).toUpperCase()}${note ? ` (${note})` : ''}`,
    ...rows.map(row => {
      const cells = columns.map((column, index) => {
        const cell = row.cells[index] ?? { main: '—' };
        const detail = fit.sectionDetails ? clip(cell.detail, MAX.detail) : '';
        return `${clip(column, MAX.header)}: ${clip(cell.main, MAX.main) || '—'}${detail ? ` (${detail})` : ''}`;
      });
      return `- ${name(row.work)}: ${cells.join('; ')}`;
    }),
    ...footnotesOf(section).filter(Boolean),
    ...(section.rows.length > rows.length ? [moreRows(section.rows.length - rows.length)] : []),
  ];
}

/** Os dois botões, cada um numa tabela alinhada à esquerda: lado a lado na tela larga, um embaixo do outro no
 * celular. Só entra o botão cujo link existe. */
function buttonsHtml(dashboardLink: string | undefined, pdfLink: string | undefined): string {
  const button = (href: string, label: string, filled: boolean) =>
    `<table role="presentation" align="left" cellspacing="0" cellpadding="0" border="0" style="margin:0 8px 8px 0"><tr><td style="${
      filled ? `background:${HEAD}` : `background:#ffffff;border:1px solid ${HEAD}`
    };border-radius:10px"><a href="${esc(href)}" style="display:inline-block;padding:${filled ? '10px 18px' : '9px 17px'};color:${
      filled ? '#ffffff' : HEAD
    };text-decoration:none;font-size:14px;font-weight:600">${esc(label)}</a></td></tr></table>`;
  const buttons = [
    dashboardLink ? button(dashboardLink, 'Abrir o Dashboard geral nesta semana', true) : '',
    pdfLink ? button(pdfLink, 'Abrir o PDF da semana', false) : '',
  ].filter(Boolean);
  return buttons.length ? `<table ${LAYOUT} style="margin:22px 0 6px"><tr><td>\n${buttons.join('\n')}\n</td></tr></table>` : '';
}
