'use client';
import { COST_ALERT_LABEL } from '@/domain/cost-control';
import type { CostBucket, CostBudgetTree, CostControlReport, CostSnapshotSummary } from '@/domain/cost-control-types';
import type { LocalDate } from '@/domain/lob';
import { formatDate } from '@/shared/format';
import { budgetPrintRows, gapText, gapTone, linkLabel, nodeLabel, percentOrDash, type CostTableView } from './budget-format';
import {
  balanceMoneyShort,
  balanceThousands,
  brasiliaTime,
  costNotices,
  hasUnlinked,
  cpiText,
  cpiTone,
  cutLabel,
  directTotals,
  historyAscending,
  indirectFormula,
  indirectVarianceNote,
  itemForecast,
  itemLabel,
  itemsByForecast,
  lowBurnText,
  moneyMonthly,
  moneyShort,
  monthChunks,
  monthlyPeriodLabel,
  monthYear,
  percent,
  plural,
  readLabel,
  showOpenMeasured,
  signedMoneyShort,
  signedThousands,
  summaryCards,
  thousands,
  trendBasis,
  TREND_BASIS_LABEL,
  varianceTone,
  type CostTone,
} from './cost-format';

/** A folha do botão "Gerar PDF" da aba 2.1, Controle de custos (19/12/2026): A4 deitado, no mesmo padrão do PDF das
 * Medições da Linha de Balanço (faixa azul com os logos, `measurement-print.tsx`). A tela põe este componente direto no
 * <body> enquanto imprime; na impressão o resto da página some e só o relatório sai; na tela ele nunca aparece.
 *
 * O PDF imprime a visão aberta na tela (`view`, V1.40.1, 19/12/2026). Nas duas saem os avisos, os seis cartões e as
 * fotos semanais. "Por pacote": a tabela inteira dos pacotes, os indiretos e os blocos de fora (fora dos pacotes e sem
 * pacote). "Por linha do orçamento": no lugar desses, a tabela "Linhas do orçamento" com cada unidade construtiva, o
 * primeiro nível dela e os itens acima do orçado (`budgetPrintRows`), sem a árvore inteira, que não cabe em folha.
 * Em 20/12/2026, o saldo do comprometido (comprometido − realizado até hoje, "—" quando dá zero ou menos) ao lado do
 * comprometido em todas as tabelas e nos indiretos; cada linha e cada total fazem a conta com os próprios números. As
 * colunas novas saíram do nome da linha e dos avisos, para a folha continuar cabendo no A4 deitado. */

/** Os mesmos logos de `LOB_PRINT_LOGOS` (lob-print.tsx), sem trazer a impressão da Linha de Balanço para esta aba. */
export const COST_PRINT_LOGOS = ['/logo-atr.png', '/logo-takt.png'];
const INK = '#1f2f3d';
const MUTED = '#59738a';
const LINE = '#c4d3df';
const TONE_COLOR: Record<CostTone, string | undefined> = { good: '#047857', warn: '#b45309', bad: '#be123c', neutral: undefined };
/** Itens de cada bloco de fora antes da linha "Outros". */
const BUCKET_ROWS = 10;
/** Fotos semanais no PDF (as mais novas). */
const HISTORY_ROWS = 12;

const cssText = (text: string) => text.replace(/["\\\n\r]/g, ' ');

function css(footer: string) {
  return `
@page {
  size: A4 landscape;
  margin: 9mm 9mm 12mm;
  @bottom-left { content: "${cssText(footer)}"; font: 7.5pt Arial, Helvetica, sans-serif; color: ${MUTED}; }
  @bottom-right { content: "Página " counter(page) " de " counter(pages); font: 7.5pt Arial, Helvetica, sans-serif; color: ${MUTED}; }
}
.cc-print-root { display: none; }
@media print {
  html, body { height: auto !important; min-height: 0 !important; overflow: visible !important; background: #fff !important; }
  body > *:not(.cc-print-root) { display: none !important; }
  .cc-print-root { display: block; }
}
.cc-print-root, .cc-print-root * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.cc-print-root { font-family: Arial, Helvetica, sans-serif; color: ${INK}; background: #fff; font-size: 9.5px; }
.cc-band { display: grid; grid-template-columns: auto 1fr; align-items: center; gap: 14px; background: #1a719f; color: #fff; border-radius: 3px; padding: 7px 12px; }
.cc-logos { display: inline-flex; align-items: center; gap: 9px; background: #fff; border-radius: 6px; padding: 4px 9px; }
.cc-logos img { height: 22px; width: auto; display: block; }
.cc-logos img.cc-takt { height: 31px; margin: -5px -7px; }
.cc-logos i { width: 1px; height: 20px; background: #cbd5e1; }
.cc-title { display: grid; gap: 3px; min-width: 0; }
.cc-title b { font-size: 14px; }
.cc-title span { font-size: 9.5px; opacity: .92; }
.cc-stamp { margin-top: 4px; display: flex; justify-content: space-between; gap: 12px; font-size: 8.5px; color: ${MUTED}; }
.cc-notice { margin-top: 5px; border: 1px solid #f5c26b; background: #fff7e6; border-radius: 3px; padding: 4px 8px; }
.cc-notice b { color: #92400e; }
.cc-notice.cc-danger { border-color: #f5b8c4; background: #fff1f2; }
.cc-notice.cc-danger b { color: #9f1239; }
.cc-cards { margin-top: 7px; display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px; }
.cc-card { border: 1px solid ${LINE}; border-radius: 4px; padding: 5px 8px; }
.cc-card small { display: block; font-size: 8.5px; color: ${MUTED}; }
.cc-card b { display: block; font-size: 15px; font-variant-numeric: tabular-nums; margin-top: 1px; }
.cc-card span { display: block; font-size: 8.5px; color: ${MUTED}; }
.cc-note { margin-top: 4px; font-size: 8.5px; color: ${MUTED}; }
.cc-section { margin-top: 10px; }
.cc-section h2 { font-size: 11px; margin: 0 0 4px; padding-bottom: 3px; border-bottom: 1.5px solid ${INK}; break-after: avoid; page-break-after: avoid; }
table.cc-table { border-collapse: collapse; width: 100%; table-layout: fixed; }
.cc-table th { background: #f1f5f8; text-align: left; font-size: 8px; font-weight: 700; padding: 3px 4px; border-bottom: 1px solid ${LINE}; vertical-align: bottom; }
.cc-table td { padding: 2.5px 4px; border-bottom: 1px solid #e6edf3; font-variant-numeric: tabular-nums; vertical-align: top; }
.cc-table thead { display: table-header-group; }
.cc-table tr { break-inside: avoid; page-break-inside: avoid; }
.cc-table .cc-r { text-align: right; }
.cc-table tr.cc-total td { background: #f7fafc; font-weight: 700; border-bottom: 0; }
.cc-table small.cc-inline { display: inline; margin-left: 3px; }
.cc-table small { display: block; font-size: 7.5px; color: ${MUTED}; }
.cc-sw { display: inline-block; width: 7px; height: 7px; border-radius: 2px; margin-right: 4px; }
.cc-stats { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px; margin-bottom: 5px; }
.cc-stats div small { display: block; font-size: 8px; color: ${MUTED}; }
.cc-stats div b { display: block; font-size: 12px; font-variant-numeric: tabular-nums; }
.cc-stats div span { display: block; font-size: 8px; color: ${MUTED}; }
.cc-two { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 10px; align-items: start; }
.cc-muted { color: ${MUTED}; }
.cc-table tr.cc-unit td { background: #eef3f7; font-weight: 700; }
.cc-table tr.cc-unit { break-after: avoid; page-break-after: avoid; }
.cc-table td.cc-lv1 { padding-left: 14px; }
.cc-table td.cc-lv2 { padding-left: 26px; }
.cc-tag { display: inline-block; margin-left: 4px; padding: 0 3px; border: 1px solid #f5b8c4; border-radius: 2px; background: #fff1f2; color: #9f1239; font-size: 7px; font-weight: 700; white-space: nowrap; }
`;
}

function BucketPrint({ title, bucket }: { title: string; bucket: CostBucket }) {
  const items = itemsByForecast(bucket.items);
  const folded = items.length > BUCKET_ROWS + 1;
  const shown = folded ? items.slice(0, BUCKET_ROWS) : items;
  const rest = folded ? items.slice(BUCKET_ROWS) : [];
  const restSum = (pick: (i: (typeof items)[number]) => number) => rest.reduce((total, i) => total + pick(i), 0);
  return (
    <div>
      <h2>{title} (R$ mil)</h2>
      <table className="cc-table">
        <colgroup>
          <col style={{ width: '40%' }} />
          <col />
          <col />
          <col />
          <col />
          <col />
        </colgroup>
        <thead>
          <tr>
            <th>Item</th>
            <th className="cc-r">Orçado</th>
            <th className="cc-r">Realizado</th>
            <th className="cc-r">Compr.</th>
            <th className="cc-r">Saldo compr.</th>
            <th className="cc-r">Tendência</th>
          </tr>
        </thead>
        <tbody>
          {shown.map(item => (
            <tr key={item.code}>
              <td>{itemLabel(item)}</td>
              <td className="cc-r">{thousands(item.budget)}</td>
              <td className="cc-r">{thousands(item.actual)}</td>
              <td className="cc-r">{thousands(item.committed)}</td>
              <td className="cc-r">{balanceThousands(item)}</td>
              <td className="cc-r">{thousands(itemForecast(item))}</td>
            </tr>
          ))}
          {rest.length > 0 && (
            <tr className="cc-muted">
              <td>Outros {plural(rest.length, 'item', 'itens')}</td>
              <td className="cc-r">{thousands(restSum(i => i.budget))}</td>
              <td className="cc-r">{thousands(restSum(i => i.actual))}</td>
              <td className="cc-r">{thousands(restSum(i => i.committed))}</td>
              <td className="cc-r">{balanceThousands({ actual: restSum(i => i.actual), committed: restSum(i => i.committed) })}</td>
              <td className="cc-r">{thousands(restSum(itemForecast))}</td>
            </tr>
          )}
          {!items.length && (
            <tr>
              <td colSpan={6} className="cc-muted">
                Nenhum item.
              </td>
            </tr>
          )}
          {items.length > 0 && (
            <tr className="cc-total">
              <td>Total</td>
              <td className="cc-r">{thousands(bucket.budget)}</td>
              <td className="cc-r">{thousands(bucket.actual)}</td>
              <td className="cc-r">{thousands(bucket.committed)}</td>
              <td className="cc-r">{balanceThousands(bucket)}</td>
              <td className="cc-r">{thousands(bucket.forecast)}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** Saldo em vermelho quando fica negativo em R$ mil (o que a célula mostra). */
const balanceTone = (value: number): CostTone => (Math.round(value / 1000) < 0 ? 'bad' : 'neutral');

const ROW_CLASS = { unidade: 'cc-unit', nivel1: '', acima: '' } as const;
const CELL_CLASS = { unidade: '', nivel1: 'cc-lv1', acima: 'cc-lv2' } as const;

/** Visão "Por linha do orçamento" (V1.40.1): as unidades construtivas, o nível 1 e os itens acima do orçado. */
function BudgetTreePrint({ tree }: { tree: CostBudgetTree }) {
  const rows = budgetPrintRows(tree);
  const { total } = tree;
  return (
    <section className="cc-section">
      <h2>Linhas do orçamento, R$ mil: unidades construtivas, nível 1 e itens acima do orçado</h2>
      <table className="cc-table">
        <colgroup>
          <col style={{ width: '23%' }} />
          <col style={{ width: '11%' }} />
          <col />
          <col />
          <col />
          <col />
          <col />
          <col />
          <col />
          <col style={{ width: '7.5%' }} />
          <col />
          <col />
        </colgroup>
        <thead>
          <tr>
            <th>Linha do orçamento</th>
            <th>Pacote</th>
            <th className="cc-r">Orçado</th>
            <th className="cc-r">Realizado até hoje</th>
            <th className="cc-r">Comprometido</th>
            <th className="cc-r">Saldo do comprometido</th>
            <th className="cc-r">Saldo</th>
            <th className="cc-r">% físico</th>
            <th className="cc-r">% financeiro</th>
            <th className="cc-r">Diferença</th>
            <th className="cc-r">Tendência</th>
            <th className="cc-r">Desvio</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ node, role, path }) => (
            <tr key={`${role}|${node.key}`} className={ROW_CLASS[role]}>
              <td className={CELL_CLASS[role]}>
                {nodeLabel(node)}
                {role === 'acima' && <span className="cc-tag">acima do orçado</span>}
                {path && <small>{path}</small>}
              </td>
              <td>{node.kind === 'item' ? linkLabel(node.link) : ''}</td>
              <td className="cc-r">{thousands(node.budget)}</td>
              <td className="cc-r">{thousands(node.actual)}</td>
              <td className="cc-r">{thousands(node.committed)}</td>
              <td className="cc-r">{balanceThousands(node)}</td>
              <td className="cc-r" style={{ color: TONE_COLOR[balanceTone(node.balance)] }}>
                {thousands(node.balance)}
              </td>
              <td className="cc-r">{percentOrDash(node.physical)}</td>
              <td className="cc-r">{percentOrDash(node.financial)}</td>
              <td className="cc-r" style={{ color: TONE_COLOR[gapTone(node.gap)] }}>
                {gapText(node.gap)}
              </td>
              <td className="cc-r">{thousands(node.forecast)}</td>
              <td className="cc-r" style={{ color: TONE_COLOR[varianceTone(node.variance)] }}>
                {signedThousands(node.variance)}
              </td>
            </tr>
          ))}
          {!rows.length && (
            <tr>
              <td colSpan={12} className="cc-muted">
                Nenhuma linha do orçamento.
              </td>
            </tr>
          )}
          {/* Total como última linha, não <tfoot>: o Chrome repete o rodapé em toda página impressa. */}
          {rows.length > 0 && (
            <tr className="cc-total">
              <td>Total ({plural(tree.itemCount, 'item', 'itens')})</td>
              <td />
              <td className="cc-r">{thousands(total.budget)}</td>
              <td className="cc-r">{thousands(total.actual)}</td>
              <td className="cc-r">{thousands(total.committed)}</td>
              <td className="cc-r">{balanceThousands(total)}</td>
              <td className="cc-r" style={{ color: TONE_COLOR[balanceTone(total.balance)] }}>
                {thousands(total.balance)}
              </td>
              <td className="cc-r">{percentOrDash(total.physical)}</td>
              <td className="cc-r">{percentOrDash(total.financial)}</td>
              <td className="cc-r" style={{ color: TONE_COLOR[gapTone(total.gap)] }}>
                {gapText(total.gap)}
              </td>
              <td className="cc-r">{thousands(total.forecast)}</td>
              <td className="cc-r" style={{ color: TONE_COLOR[varianceTone(total.variance)] }}>
                {signedThousands(total.variance)}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <p className="cc-note">
        {tree.overBudgetItems ? '' : 'Nenhum item acima do orçado. '}Saldo do comprometido = comprometido − realizado até hoje (zero ou
        menos, &quot;—&quot;); % financeiro = realizado até o corte ÷ orçado; diferença = % financeiro − % físico; a tendência de cada linha
        usa o % físico dela, e a soma das linhas pode diferir da tendência do cartão (lá os indiretos vão pelo tempo e cada pacote é uma
        conta só).
      </p>
      {!tree.named && <p className="cc-note">Nomes dos grupos chegam com a próxima leitura do Sienge.</p>}
    </section>
  );
}

export function CostControlPrint({
  report,
  history,
  readAt,
  work,
  today,
  printedAt,
  printedBy,
  view,
}: {
  report: CostControlReport;
  history: readonly CostSnapshotSummary[];
  readAt: string | null;
  work?: { code: string; name: string };
  today: LocalDate;
  printedAt: string;
  printedBy?: string;
  /** A visão aberta na tela: o PDF imprime a mesma (V1.40.1). */
  view: CostTableView;
}) {
  const title = `Controle de custos${work ? ` · ${work.code} · ${work.name}` : ''}`;
  const footer = `Obra 360 · ${title}`;
  const direct = directTotals(report.packages);
  const notices = costNotices(report);
  const note = indirectVarianceNote(report);
  const { indirect } = report;
  const months = indirect.monthly;
  const photos = historyAscending(history).slice(-HISTORY_ROWS);
  const cut = report.cutDate
    ? `corte na ${report.measurementNumber ? `Medição ${report.measurementNumber}` : 'medição'} de ${formatDate(report.cutDate)}`
    : 'sem medição fechada';
  return (
    <div className="cc-print-root" data-testid="pdf-custos">
      <style>{css(footer)}</style>
      <header className="cc-band">
        <span className="cc-logos">
          {/* eslint-disable-next-line @next/next/no-img-element -- impressão: a imagem precisa estar no DOM, sem o carregamento preguiçoso do next/image */}
          <img src={COST_PRINT_LOGOS[0]} alt="ATR Incorporadora" />
          <i aria-hidden />
          {/* eslint-disable-next-line @next/next/no-img-element -- idem */}
          <img src={COST_PRINT_LOGOS[1]} alt="Takt Engenharia" className="cc-takt" />
        </span>
        <div className="cc-title">
          <b>{title}</b>
          <span>
            {readAt ? `Lido do Sienge ${readLabel(readAt, today)}` : 'Sem leitura do Sienge'} · {cut} · valores nominais, sem INCC
          </span>
        </div>
      </header>
      <div className="cc-stamp">
        <span>
          {printedAt}
          {printedBy ? ` por ${printedBy}` : ''}
        </span>
        {view === 'orcamento' ? (
          <span>
            Por linha do orçamento · {plural(report.budgetTree.itemCount, 'item', 'itens')} ·{' '}
            {plural(report.budgetTree.overBudgetItems, 'item acima do orçado', 'itens acima do orçado')}
          </span>
        ) : (
          <span>
            {plural(report.packages.length, 'pacote', 'pacotes')} · {plural(report.alertCount, 'pacote com aviso', 'pacotes com aviso')}
          </span>
        )}
      </div>
      {notices.map(notice => (
        <p key={notice.id} className={`cc-notice ${notice.tone === 'danger' ? 'cc-danger' : ''}`}>
          <b>{notice.title}</b> {notice.text}
        </p>
      ))}
      <div className="cc-cards">
        {summaryCards(report).map(card => (
          <div key={card.label} className="cc-card">
            <small>{card.label}</small>
            <b style={{ color: TONE_COLOR[card.valueTone] }}>{card.value}</b>
            <span style={{ color: TONE_COLOR[card.hintTone] }}>{card.hint}</span>
          </div>
        ))}
      </div>
      {note && <p className="cc-note">{note}</p>}

      {view === 'orcamento' && <BudgetTreePrint tree={report.budgetTree} />}

      {view === 'pacote' && (
        <>
          <section className="cc-section">
            <h2>Pacotes de serviço (diretos), R$ mil, ordem da Linha de Balanço</h2>
            <table className="cc-table">
              <colgroup>
                <col style={{ width: '16%' }} />
                <col />
                <col />
                <col />
                <col />
                <col />
                <col />
                <col />
                <col style={{ width: '4.5%' }} />
                <col />
                <col />
                <col style={{ width: '15%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th>Pacote</th>
                  <th className="cc-r">Orçado</th>
                  <th className="cc-r">Medido</th>
                  <th className="cc-r">Agregado</th>
                  <th className="cc-r">Realizado até o corte</th>
                  <th className="cc-r">Realizado até hoje</th>
                  <th className="cc-r">Comprometido</th>
                  <th className="cc-r">Saldo do comprometido</th>
                  <th className="cc-r">IDC</th>
                  <th className="cc-r">Tendência</th>
                  <th className="cc-r">Desvio</th>
                  <th>Avisos</th>
                </tr>
              </thead>
              <tbody>
                {report.packages.map(row => (
                  <tr key={row.serviceId}>
                    <td>
                      <span className="cc-sw" style={{ background: row.color }} />
                      {row.name}
                    </td>
                    <td className="cc-r">{thousands(row.budget)}</td>
                    <td className="cc-r">
                      {percent(row.measured)}
                      {showOpenMeasured(row) && <small>aberta {percent(row.measuredOpen!)}</small>}
                    </td>
                    <td className="cc-r">{thousands(row.earned)}</td>
                    <td className="cc-r">{thousands(row.actualAtCut)}</td>
                    <td className="cc-r">{thousands(row.actual)}</td>
                    <td className="cc-r">{thousands(row.committed)}</td>
                    <td className="cc-r">{balanceThousands(row)}</td>
                    <td className="cc-r" style={{ color: TONE_COLOR[cpiTone(row.cpi)] }}>
                      {cpiText(row.cpi)}
                    </td>
                    <td className="cc-r">
                      {thousands(row.forecast)}
                      <small className="cc-inline">{TREND_BASIS_LABEL[trendBasis(row)]}</small>
                    </td>
                    <td className="cc-r" style={{ color: TONE_COLOR[varianceTone(row.variance)] }}>
                      {signedThousands(row.variance)}
                    </td>
                    <td>{row.alerts.map(alert => COST_ALERT_LABEL[alert]).join('; ')}</td>
                  </tr>
                ))}
                {/* Total como última linha, não <tfoot>: o Chrome repete o rodapé em toda página impressa. */}
                <tr className="cc-total">
                  <td>Diretos ({plural(direct.count, 'pacote', 'pacotes')})</td>
                  <td className="cc-r">{thousands(direct.budget)}</td>
                  <td className="cc-r">{percent(direct.measured)}</td>
                  <td className="cc-r">{thousands(direct.earned)}</td>
                  <td className="cc-r">{thousands(direct.actualAtCut)}</td>
                  <td className="cc-r">{thousands(direct.actual)}</td>
                  <td className="cc-r">{thousands(direct.committed)}</td>
                  <td className="cc-r">{balanceThousands(direct)}</td>
                  <td className="cc-r">{cpiText(direct.cpi)}</td>
                  <td className="cc-r">{thousands(direct.forecast)}</td>
                  <td className="cc-r">{signedThousands(direct.variance)}</td>
                  <td />
                </tr>
              </tbody>
            </table>
            <p className="cc-note">
              Saldo do comprometido = comprometido − realizado até hoje; zero ou menos aparece como &quot;—&quot;. Cada linha e o total
              fazem a conta com os próprios números.
            </p>
          </section>

          <section className="cc-section" style={{ breakInside: 'avoid' }}>
            <h2>Indiretos</h2>
            <div className="cc-stats">
              <div>
                <small>Orçado</small>
                <b>{moneyShort(indirect.budget)}</b>
              </div>
              <div>
                <small>{report.cutDate ? 'Realizado até o corte' : 'Realizado até hoje'}</small>
                <b>{moneyShort(report.cutDate ? indirect.actualAtCut : indirect.actual)}</b>
                {report.cutDate && <span>até hoje {moneyShort(indirect.actual)}</span>}
              </div>
              <div>
                <small>Comprometido</small>
                <b>{moneyShort(indirect.committed)}</b>
              </div>
              <div>
                <small>Saldo do comprometido</small>
                <b>{balanceMoneyShort(indirect)}</b>
                <span>comprometido − realizado até hoje</span>
              </div>
              <div>
                <small>Gasto por mês</small>
                <b>{moneyMonthly(indirect.monthlyAverage)}</b>
                <span>orçado por mês {moneyMonthly(indirect.monthlyBudget)}</span>
              </div>
              <div>
                <small>Tendência</small>
                <b>{moneyShort(indirect.forecast)}</b>
                <span style={{ color: TONE_COLOR[varianceTone(indirect.variance)] }}>desvio {signedMoneyShort(indirect.variance)}</span>
              </div>
            </div>
            {months.length > 0 && (
              <>
                <p className="cc-note">Realizado dos indiretos por mês de emissão, {monthlyPeriodLabel(months)} (R$ mil).</p>
                {monthChunks(months).map(chunk => (
                  <table key={chunk[0].month} className="cc-table" style={{ marginTop: 3 }}>
                    <colgroup>
                      <col style={{ width: '10%' }} />
                      {Array.from({ length: 12 }, (_, i) => (
                        <col key={i} />
                      ))}
                    </colgroup>
                    <thead>
                      <tr>
                        <th>Mês</th>
                        {chunk.map(m => (
                          <th key={m.month} className="cc-r">
                            {monthYear(m.month)}
                            {m.month === today.slice(0, 7) ? '*' : ''}
                          </th>
                        ))}
                        {Array.from({ length: 12 - chunk.length }, (_, i) => (
                          <th key={`v${i}`} />
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>Realizado</td>
                        {chunk.map(m => (
                          <td key={m.month} className="cc-r">
                            {thousands(m.amount)}
                          </td>
                        ))}
                        {Array.from({ length: 12 - chunk.length }, (_, i) => (
                          <td key={`v${i}`} />
                        ))}
                      </tr>
                    </tbody>
                  </table>
                ))}
              </>
            )}
            <p className="cc-note">
              {indirectFormula(report, today)}
              {months.some(m => m.month === today.slice(0, 7)) ? ' * mês parcial.' : ''}
            </p>
            {indirect.lowBurn && (
              <p className="cc-notice">
                <b>Gasto baixo:</b> {lowBurnText(indirect)}
              </p>
            )}
          </section>

          <section className="cc-section cc-two">
            <BucketPrint title="Fora dos pacotes" bucket={report.outside} />
            {hasUnlinked(report.unlinked) ? (
              <BucketPrint title="Sem pacote" bucket={report.unlinked} />
            ) : (
              <div>
                <h2>Sem pacote</h2>
                <p className="cc-note">
                  <b style={{ color: TONE_COLOR.good }}>Nada sem pacote.</b> Todo item do orçamento e todo gasto do Sienge caem num pacote,
                  nos indiretos ou fora dos pacotes.
                </p>
              </div>
            )}
          </section>
        </>
      )}

      <section className="cc-section" style={{ breakInside: 'avoid' }}>
        <h2>Semana a semana</h2>
        {photos.length ? (
          <table className="cc-table">
            <thead>
              <tr>
                <th>Foto</th>
                <th>Corte</th>
                <th className="cc-r">Orçado</th>
                <th className="cc-r">Realizado até o corte</th>
                <th className="cc-r">Tendência</th>
                <th className="cc-r">IDC</th>
              </tr>
            </thead>
            <tbody>
              {photos.map(p => (
                <tr key={`${p.takenOn}|${p.readAt}`}>
                  <td>
                    {formatDate(p.takenOn)} · lida às {brasiliaTime(p.readAt)}
                  </td>
                  <td>{cutLabel(p)}</td>
                  <td className="cc-r">{moneyShort(p.totals.budget)}</td>
                  <td className="cc-r">{moneyShort(p.totals.actualAtCut)}</td>
                  <td className="cc-r">{moneyShort(p.totals.forecast)}</td>
                  <td className="cc-r">{cpiText(p.totals.cpi)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="cc-note">Nenhuma foto gravada ainda.</p>
        )}
      </section>
    </div>
  );
}
