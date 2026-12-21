import type { LocalDate } from './entities';
import { committedBalance, overBudgetItemNodes } from './cost-budget-tree';
import { COST_RULES, type CostBudgetNode, type CostControlReport, type CostPackageRow } from './cost-control-types';

/** E-mail semanal do Controle de custos (aba 2.1, 19/12/2026, regra 6 de `cost-control-types.ts`). Toda segunda-feira,
 * depois da leitura das 7h de Brasília (`infrastructure/cost-control-scheduler.ts`), cada obra que já tem foto do
 * controle de custos manda UM e-mail por pessoa: o administrador e quem tem o módulo "custos" liberado, com a obra. O
 * texto sai só dos números da tela (sem IA): data de corte, totais, os 5 pacotes com maior estouro, quantos têm aviso,
 * desde a V1.40.1 quantos itens do orçamento estão acima do orçado (com os 3 piores pelo saldo, da visão "Por linha do
 * orçamento") e o botão para a aba 2.1. Puro: quem lê o banco e grava na fila (`outbound_emails`) é o agendador.
 * Desde 20/12/2026, o "Saldo do comprometido" logo abaixo do comprometido nos totais (comprometido − realizado até hoje;
 * "—" quando dá zero ou menos, regra do usuário). */

export const COST_CONTROL_EMAIL_KIND = 'obra360.controle_custos';
/** A seção liberada por pessoa (`MODULES` em `application/module-access.ts`). */
export const COST_CONTROL_SECTION = 'custos';
/** Pacotes do quadro "maiores estouros". */
export const COST_EMAIL_TOP = 5;
/** Itens do orçamento acima do orçado citados pelo nome (os piores pelo saldo). */
export const COST_EMAIL_OVER_ITEMS = 3;

/** Um e-mail por obra, por pessoa e por segunda-feira: a fila recusa a mesma chave, mesmo depois de o servidor reiniciar. */
export const costControlEmailKey = (day: LocalDate, workId: string, userId: string) =>
  `${COST_CONTROL_EMAIL_KIND}:${day}:${workId}:${userId}`;

export interface CostControlEmail {
  subject: string;
  html: string;
  text: string;
}

export interface CostControlEmailInput {
  workId: string;
  workName: string;
  report: CostControlReport;
  /** Dia da leitura (a segunda-feira). */
  takenOn: LocalDate;
  /** Endereço público do sistema (`emailSiteOrigin`); sem https, o e-mail sai sem botão. */
  siteOrigin: string | undefined;
  firstName?: string;
}

/** Quem recebe o e-mail de uma obra: o administrador e quem tem o módulo "custos", desde que tenha a obra (o admin tem
 * todas pela regra da 0058). Ordem pelo nome. Puro. */
export function costEmailRecipients<
  T extends { id: string; name: string; role: string; workIds: readonly string[]; modules: readonly string[] },
>(profiles: readonly T[], workId: string): T[] {
  const seen = new Set<string>();
  return profiles
    .filter(p => (p.role === 'admin' || p.modules.includes(COST_CONTROL_SECTION)) && p.workIds.includes(workId))
    .filter(p => (seen.has(p.id) ? false : (seen.add(p.id), true)))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.id.localeCompare(b.id));
}

/** Os pacotes com tendência acima do orçado, do maior estouro para o menor. Puro. */
export function topOverruns(report: Pick<CostControlReport, 'packages'>, count: number = COST_EMAIL_TOP): CostPackageRow[] {
  return report.packages
    .filter(p => p.variance > 0)
    .sort((a, b) => b.variance - a.variance || a.name.localeCompare(b.name, 'pt-BR'))
    .slice(0, count);
}

/** A aba 2.1 da obra; `undefined` sem endereço público https (o mesmo critério do relatório semanal). */
export function costControlLink(origin: string | undefined, workId: string): string | undefined {
  const value = origin?.trim();
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return undefined;
    const link = `${url.origin}/obras/${encodeURIComponent(workId)}/custos`;
    return link.length <= 600 ? link : undefined;
  } catch {
    return undefined;
  }
}

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function clip(text: string | undefined | null, max: number): string {
  const value = (text ?? '').replace(/\s+/g, ' ').trim();
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}
/** "R$ 1.234.568" (reais inteiros: o e-mail é para ler de relance; a tela tem os centavos). */
export function brl(value: number): string {
  const rounded = Math.round(value);
  const digits = Math.abs(rounded)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${rounded < 0 ? '−' : ''}R$ ${digits}`;
}
/** Em R$ mil, para o saldo da linha do orçamento: "−R$ 1.235 mil"; abaixo de R$ 10 mil com uma casa ("−R$ 2,5 mil"). */
export function brlThousand(value: number): string {
  const abs = Math.abs(value);
  const text =
    abs < 9_950
      ? (Math.round(abs / 100) / 10).toFixed(1).replace('.', ',')
      : Math.round(abs / 1000)
          .toString()
          .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${value < 0 && text !== '0,0' ? '−' : ''}R$ ${text} mil`;
}
/** Os itens do orçamento acima do orçado (regra 3 da visão "Por linha do orçamento"), do saldo mais negativo ao menos.
 * Puro. */
export const overBudgetItems = (report: Pick<CostControlReport, 'budgetTree'>, count: number = COST_EMAIL_OVER_ITEMS): CostBudgetNode[] =>
  overBudgetItemNodes(report.budgetTree.nodes).slice(0, count);
/** Saldo do comprometido (comprometido − realizado até hoje) em reais inteiros, ou "—" quando dá zero ou menos. */
export const committedBalanceBrl = (m: { actual: number; committed: number }) => {
  const balance = committedBalance(m);
  return balance === null ? '—' : brl(balance);
};
/** Desvio com sinal: "+R$ 120.000" (estouro), "−R$ 50.000" (economia), "R$ 0". */
export const signedBrl = (value: number) => (Math.round(value) > 0 ? `+${brl(value)}` : brl(value));
/** IDC com duas casas ("0,97"), ou "—" sem medição ou sem realizado. */
export const cpiText = (cpi: number | null) => (cpi === null ? '—' : cpi.toFixed(2).replace('.', ','));
/** AAAA-MM-DD → DD/MM/AAAA. */
const dateBr = (day: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : day;
};
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** A frase da data de corte (regra 3) e o aviso da medição velha (regra 6), se houver. */
function cutLines(report: CostControlReport): { cut: string; warning?: string } {
  if (!report.cutDate)
    return {
      cut: 'Data de corte: nenhuma medição fechada na Linha de Balanço.',
      warning: 'Sem medição fechada, o realizado é o emitido até hoje e a tendência não usa o avanço da obra.',
    };
  const number = report.measurementNumber !== null ? `medição nº ${report.measurementNumber}` : 'última medição';
  const cut = `Data de corte: ${number}, de ${dateBr(report.cutDate)}.`;
  if (!report.measurementStale) return { cut };
  const age = report.measurementAgeDays !== null ? ` tem ${plural(report.measurementAgeDays, 'dia', 'dias')}` : ' passou de 7 dias';
  return {
    cut,
    warning: `A última medição fechada${age}: feche a medição da semana na Linha de Balanço para a tendência usar o avanço de agora.`,
  };
}

function subjectOf(workName: string, variance: number): string {
  const name = clip(workName, 80) || 'Obra';
  const rounded = Math.round(variance);
  const trend =
    rounded > 0
      ? `tendência ${brl(rounded)} acima do orçado`
      : rounded < 0
        ? `tendência ${brl(-rounded)} abaixo do orçado`
        : 'tendência no orçado';
  return `Controle de custos · ${name}: ${trend}`.replace(/[\r\n]+/g, ' ').slice(0, 200);
}

const HEAD = '#0a364d';
const MUTED = '#59738a';
const LINE = '#dde6ed';
const WARN = { fg: '#7a5200', bg: '#fff3d6', line: '#f0d48f' };
const RED = '#b42318';
const GREEN = '#067647';
const LAYOUT = 'role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"';
const SMALL = `font-size:12px;color:${MUTED}`;
const FOOTER = 'Obra 360 · ATR Incorporadora — mensagem automática, não responda.';
export const COST_EMAIL_RULE =
  'Você recebe este e-mail porque tem o Controle de custos (aba 2.1) desta obra. Ele sai toda segunda-feira, depois da leitura do Sienge das 7h.';

/** Assunto, HTML e texto do e-mail de uma obra para uma pessoa. Puro. */
export function costControlEmail(input: CostControlEmailInput): CostControlEmail {
  const { report } = input;
  const name = clip(input.workName, 80) || 'Obra';
  const subject = subjectOf(input.workName, report.totals.variance);
  const greeting = input.firstName ? `Olá, ${clip(input.firstName, 40)}.` : 'Olá.';
  const lead = `Controle de custos de ${name}, com a leitura do Sienge de ${dateBr(input.takenOn)}.`;
  const { cut, warning } = cutLines(report);
  const t = report.totals;
  const totals: [string, string, string?][] = [
    ['Orçado', brl(t.budget)],
    ['Realizado até o corte', brl(t.actualAtCut)],
    ['Comprometido', brl(t.committed)],
    ['Saldo do comprometido', committedBalanceBrl(t)],
    ['Tendência', brl(t.forecast)],
    [
      'Desvio (tendência − orçado)',
      signedBrl(t.variance),
      Math.round(t.variance) > 0 ? RED : Math.round(t.variance) < 0 ? GREEN : undefined,
    ],
    ['IDC', cpiText(t.cpi)],
  ];
  const todayNote = [
    Math.round(t.actual) !== Math.round(t.actualAtCut)
      ? `Realizado até hoje: ${brl(t.actual)} (o que passa da data de corte não entra no IDC).`
      : '',
    'Saldo do comprometido = comprometido − realizado até hoje; "—" quando dá zero ou menos.',
  ]
    .filter(Boolean)
    .join(' ');
  const top = topOverruns(report);
  const alerts =
    report.alertCount > 0
      ? `${plural(report.alertCount, 'pacote com aviso', 'pacotes com aviso')} (saldo maior que o que falta executar, contratado acima do orçado ou gasto sem medição): veja os selos na tela.`
      : 'Nenhum pacote com aviso.';
  const overCount = report.budgetTree.overBudgetItems;
  const overWorst = overCount > 0 ? overBudgetItems(report) : [];
  const overLine =
    overCount > 0
      ? `${plural(overCount, 'item do orçamento acima do orçado', 'itens do orçamento acima do orçado')} (realizado + comprometido passa do orçado com ${Math.round(
          COST_RULES.committedTolerance * 100,
        )}% de folga): veja a visão "Por linha do orçamento" na tela.`
      : '';
  const overItem = (node: CostBudgetNode) =>
    `${clip([node.code, node.description].filter(Boolean).join(' '), 80)}: saldo ${brlThousand(node.balance)}`;
  const link = costControlLink(input.siteOrigin, input.workId);

  const cell = (value: string, extra = '') => `<td style="padding:7px 10px;border-top:1px solid ${LINE};${extra}">${esc(value)}</td>`;
  const html: string[] = [
    `<p style="margin:0 0 12px">${esc(greeting)}</p>`,
    `<p style="margin:0 0 8px">${esc(lead)}</p>`,
    `<p style="margin:0 0 12px;font-weight:600">${esc(cut)}</p>`,
  ];
  const text: string[] = [greeting, '', lead, cut];
  if (warning) {
    html.push(
      `<table ${LAYOUT} style="margin:0 0 14px"><tr><td style="padding:10px 12px;background:${WARN.bg};border:1px solid ${WARN.line};border-radius:10px;color:${WARN.fg};font-size:14px">${esc(warning)}</td></tr></table>`,
    );
    text.push(`ATENÇÃO: ${warning}`);
  }
  html.push(
    `<table ${LAYOUT} style="margin:6px 0 4px;font-size:14px;border:1px solid ${LINE};border-radius:10px;border-collapse:separate">${totals
      .map(
        ([label, value, color], index) =>
          `<tr>${cell(label, index === 0 ? 'border-top:0' : '')}${cell(value, `text-align:right;font-weight:600;${index === 0 ? 'border-top:0;' : ''}${color ? `color:${color};` : ''}`)}</tr>`,
      )
      .join('')}</table>`,
  );
  text.push('', 'TOTAIS', ...totals.map(([label, value]) => `- ${label}: ${value}`));
  if (todayNote) {
    html.push(`<p style="margin:4px 0 0;${SMALL}">${esc(todayNote)}</p>`);
    text.push(todayNote);
  }

  html.push(`<p style="margin:20px 0 6px;font-weight:700;color:${HEAD}">Maiores estouros</p>`);
  text.push('', 'MAIORES ESTOUROS');
  if (top.length) {
    html.push(
      `<table ${LAYOUT} style="font-size:13px;border:1px solid ${LINE};border-radius:10px;border-collapse:separate"><tr style="color:${MUTED}"><td style="padding:7px 10px">Pacote</td><td style="padding:7px 10px;text-align:right">Orçado</td><td style="padding:7px 10px;text-align:right">Tendência</td><td style="padding:7px 10px;text-align:right">Desvio</td></tr>${top
        .map(
          p =>
            `<tr>${cell(clip(p.name, 60))}${cell(brl(p.budget), 'text-align:right')}${cell(brl(p.forecast), 'text-align:right')}${cell(signedBrl(p.variance), `text-align:right;font-weight:600;color:${RED}`)}</tr>`,
        )
        .join('')}</table>`,
    );
    text.push(...top.map(p => `- ${clip(p.name, 60)}: orçado ${brl(p.budget)}, tendência ${brl(p.forecast)} (${signedBrl(p.variance)})`));
  } else {
    html.push(`<p style="margin:0;font-size:14px">Nenhum pacote com tendência acima do orçado.</p>`);
    text.push('Nenhum pacote com tendência acima do orçado.');
  }
  html.push(`<p style="margin:14px 0 0;font-size:14px">${esc(alerts)}</p>`);
  text.push('', alerts);
  if (overLine) {
    html.push(`<p style="margin:10px 0 0;font-size:14px">${esc(overLine)}</p>`);
    text.push(overLine);
    if (overWorst.length) {
      const worstHead = `${overWorst.length === 1 ? 'O pior' : `Os ${overWorst.length} piores`} pelo saldo:`;
      html.push(
        `<p style="margin:4px 0 0;${SMALL}">${esc(worstHead)}</p><ul style="margin:4px 0 0;padding-left:20px;font-size:13px">${overWorst
          .map(node => `<li>${esc(overItem(node))}</li>`)
          .join('')}</ul>`,
      );
      text.push(worstHead, ...overWorst.map(node => `- ${overItem(node)}`));
    }
  }

  if (link) {
    html.push(
      `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:18px 0 0"><tr><td style="background:${HEAD};border-radius:10px"><a href="${esc(link)}" style="display:inline-block;padding:10px 18px;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600">Abrir o Controle de custos</a></td></tr></table>`,
    );
    text.push('', `Abrir o Controle de custos: ${link}`);
  }
  html.push(`<p style="margin:20px 0 0;${SMALL}">${esc(COST_EMAIL_RULE)}</p>`);
  text.push('', COST_EMAIL_RULE, '', FOOTER);
  return { subject, html: frameHtml(subject, html.join('\n')), text: text.join('\n') };
}

function frameHtml(subject: string, body: string): string {
  return `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f7f9">
<table ${LAYOUT} style="background:#f4f7f9">
<tr><td align="center" style="padding:24px 12px">
<table ${LAYOUT} style="max-width:600px;background:#ffffff;border:1px solid ${LINE};border-radius:16px;overflow:hidden;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#0d1f2b">
<tr><td style="background:${HEAD};padding:18px 24px;color:#ffffff;font-size:18px;font-weight:700">Obra 360<span style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#8cc6e4;font-weight:600">&nbsp;· Controle de custos</span></td></tr>
<tr><td style="height:4px;background:#56a9d4;font-size:0;line-height:0">&nbsp;</td></tr>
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
