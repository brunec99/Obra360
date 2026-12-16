'use client';
import {
  BAND_H,
  BODY_GAP,
  BODY_H,
  CARDS_H,
  CHART_W,
  FOOT_H,
  GAP,
  HEAD_H,
  LABEL_W,
  META_H,
  MILESTONE_STRIP_H,
  PACKAGES_W,
  PLOT_W,
  PRINT_MARGIN_MM,
  PRINT_PAPER,
  SHEET_H,
  SHEET_W,
  packageRows,
  type PrintCard,
  type PrintChart,
  type PrintPackage,
  type PrintRow,
} from './lob-print-layout';
import { inkOn } from './lob-model';

/** As folhas do botão "Imprimir" da Linha de Balanço (modelo aprovado em 03/12/2026, A3 deitada). A tela
 * (`lob-view.tsx`) monta tudo com o que está nela (filtros, período, linha de base, "Caminho crítico") e põe
 * este componente direto no <body> enquanto imprime. Na impressão o resto da página some e só as folhas
 * saem; na tela, elas nunca aparecem. As contas ficam em `lob-print-layout.ts`.
 *
 * Marcos (16/12/2026, pedido da Giovanna): losango no local e linha tracejada na obra inteira, como na tela, com a
 * legenda deles no rodapé quando a folha tem algum. */

export const LOB_PRINT_LOGOS = ['/logo-atr.png', '/logo-takt.png'];

export interface LobPrintProps {
  title: string;
  subtitle: string;
  /** "Impresso em 03/12/2026 às 16:40". */
  printedAt: string;
  printedBy?: string;
  cards: PrintCard[];
  summary: string;
  filters: string;
  chart: PrintChart;
  packages: PrintPackage[];
}

const INK = '#1f2f3d';
const MUTED = '#59738a';
const LINE = '#c4d3df';
const ALERT = '#be123c';
const TODAY = '#b45309';
const MEASUREMENT = '#1a719f';
const BASELINE = '#8ea4b7';
/** Regra 6: a parte já medida sai clara, o que falta sai cheio. */
const MEASURED_OPACITY = 0.42;

const CSS = `
@page { size: ${PRINT_PAPER}; margin: ${PRINT_MARGIN_MM}mm; }
.lob-print-root { display: none; }
@media print {
  html, body { height: auto !important; min-height: 0 !important; overflow: visible !important; background: #fff !important; }
  body > *:not(.lob-print-root) { display: none !important; }
  .lob-print-root { display: block; }
}
.lob-print-root, .lob-print-root * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.lob-print-root { font-family: Arial, Helvetica, sans-serif; color: ${INK}; background: #fff; }
.lp-sheet { width: ${SHEET_W}px; height: ${SHEET_H}px; overflow: hidden; display: flex; flex-direction: column; gap: ${GAP}px; break-after: page; page-break-after: always; }
.lp-sheet:last-child { break-after: auto; page-break-after: auto; }
.lp-band { height: ${BAND_H}px; flex: none; display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 16px; background: #1a719f; color: #fff; border-radius: 3px; padding: 0 12px; }
.lp-logos { display: inline-flex; align-items: center; gap: 10px; background: #fff; border-radius: 6px; padding: 4px 10px; }
.lp-logos img { height: 28px; width: auto; display: block; }
.lp-logos img.lp-takt { height: 38px; margin: -5px -8px; }
.lp-logos i { width: 1px; height: 26px; background: #cbd5e1; }
.lp-title { display: grid; gap: 3px; text-align: center; min-width: 0; }
.lp-title b { font-size: 18px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.lp-title span { font-size: 12px; opacity: .92; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.lp-stamp { text-align: right; font-size: 11.5px; line-height: 1.45; white-space: nowrap; }
.lp-cards { height: ${CARDS_H}px; flex: none; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; }
.lp-card { border: 1px solid ${LINE}; border-radius: 4px; padding: 6px 10px; overflow: hidden; }
.lp-card small { display: block; font-size: 10.5px; color: ${MUTED}; white-space: nowrap; }
.lp-card div { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.lp-card b { font-size: 18px; font-variant-numeric: tabular-nums; }
.lp-card span { font-size: 10.5px; color: ${MUTED}; margin-left: 6px; }
.lp-card span.lp-alert { color: ${ALERT}; font-weight: 700; }
.lp-meta { height: ${META_H}px; flex: none; display: flex; justify-content: space-between; gap: 16px; font-size: 11.5px; line-height: ${META_H}px; color: ${MUTED}; padding: 0 2px; white-space: nowrap; overflow: hidden; }
.lp-body { height: ${BODY_H}px; flex: none; display: flex; gap: ${BODY_GAP}px; }
.lp-chart { width: ${CHART_W}px; height: ${BODY_H}px; flex: none; border: 1px solid ${LINE}; }
.lp-chart svg { display: block; }
.lp-pk { width: ${PACKAGES_W}px; flex: none; align-self: flex-start; border: 1px solid ${LINE}; }
.lp-pk table { border-collapse: collapse; width: 100%; table-layout: fixed; }
.lp-pk th { height: 24px; background: #f1f5f8; text-align: left; padding: 0 6px; border-bottom: 1px solid ${LINE}; font-size: 10.5px; font-weight: 700; }
.lp-pk td { padding: 0 6px; border-bottom: 1px solid #e6edf3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
.lp-pk .lp-r { text-align: right; }
.lp-sw { display: inline-block; width: 10px; height: 10px; border-radius: 2px; vertical-align: -1px; margin-right: 5px; }
.lp-foot { height: ${FOOT_H}px; flex: none; display: flex; justify-content: space-between; align-items: center; gap: 16px; font-size: 10.5px; color: ${MUTED}; padding: 0 2px; white-space: nowrap; }
.lp-legend { display: flex; gap: 14px; align-items: center; }
.lp-legend span { display: inline-flex; align-items: center; gap: 5px; }
.lp-lg { display: inline-block; width: 20px; height: 9px; border-radius: 1.5px; }
`;

/** "01/06/26": o quadro de pacotes tem 300 px e a data por extenso cortava. */
const shortDay = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(2, 4)}`;
const pct = (value: number) => `${Math.round(value)}%`;
/** Losango de meia diagonal `r` com centro em (cx, cy). */
const diamond = (cx: number, cy: number, r: number) => `M${cx} ${cy - r}L${cx + r} ${cy}L${cx} ${cy + r}L${cx - r} ${cy}Z`;

function Chart({ chart, rows, sheet }: { chart: PrintChart; rows: PrintRow[]; sheet: number }) {
  const width = CHART_W - 2;
  const height = BODY_H - 2;
  const plotLeft = LABEL_W;
  const rowsTop = HEAD_H + chart.stripH;
  const rowsBottom = rowsTop + rows.length * chart.rowHeight;
  const clipId = `lob-print-plot-${sheet}`;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Linha de Balanço">
      <defs>
        <clipPath id={clipId}>
          <rect x={plotLeft} y={HEAD_H} width={PLOT_W} height={height - HEAD_H} />
        </clipPath>
      </defs>
      {/* Régua: anos em cima, meses (ou trimestres) embaixo. */}
      <rect x={0} y={0} width={width} height={HEAD_H} fill="#f1f5f8" />
      <line x1={0} y1={HEAD_H / 2} x2={width} y2={HEAD_H / 2} stroke="#dce6ee" />
      <line x1={0} y1={HEAD_H} x2={width} y2={HEAD_H} stroke={LINE} />
      {chart.ruler.top.map(c => (
        <text key={`y${c.x}`} x={plotLeft + c.x + c.width / 2} y={14} fontSize={10.5} fontWeight={700} textAnchor="middle" fill={INK}>
          {c.label}
        </text>
      ))}
      {chart.ruler.bottom.map(c => (
        <text key={`m${c.x}`} x={plotLeft + c.x + 3} y={HEAD_H - 6} fontSize={9} fill={MUTED}>
          {c.label}
        </text>
      ))}
      {/* Locais: faixas alternadas, de cima para baixo. */}
      {rows.map((row, index) => (
        <g key={row.local.id}>
          {index % 2 === 1 && <rect x={plotLeft} y={HEAD_H + row.y} width={PLOT_W + 8} height={row.height} fill="#f8fafc" />}
          <line x1={0} y1={HEAD_H + row.y + row.height} x2={width} y2={HEAD_H + row.y + row.height} stroke="#e6edf3" />
          <text
            x={plotLeft - 8}
            y={HEAD_H + row.y + row.height / 2 + 3.5}
            fontSize={Math.min(10.5, Math.max(7.5, row.height * 0.45))}
            textAnchor="end"
            fill={INK}
          >
            {row.local.name.length > 16 ? `${row.local.name.slice(0, 15)}…` : row.local.name}
          </text>
        </g>
      ))}
      {/* Faixa dos marcos da obra inteira (16/12/2026), logo abaixo da régua. */}
      {chart.stripH > 0 && (
        <>
          <line x1={0} y1={rowsTop} x2={width} y2={rowsTop} stroke="#e6edf3" />
          <text x={plotLeft - 8} y={HEAD_H + chart.stripH / 2 + 3} fontSize={8.5} textAnchor="end" fill={MUTED}>
            Obra inteira
          </text>
        </>
      )}
      {chart.ruler.lines.map(l => (
        <line
          key={`g${l.x}`}
          x1={plotLeft + l.x}
          y1={l.strong ? 0 : HEAD_H / 2}
          x2={plotLeft + l.x}
          y2={rowsBottom}
          stroke={l.strong ? LINE : '#eef3f7'}
        />
      ))}
      <line x1={plotLeft} y1={0} x2={plotLeft} y2={height} stroke={LINE} />
      <g clipPath={`url(#${clipId})`}>
        {rows.flatMap(row =>
          row.blocks.map(b => {
            const top = HEAD_H + row.y + b.y;
            const x = plotLeft + b.x;
            if (b.shape === 'diamond') {
              // Marco no local: cumprido sai claro, passou do prazo sai vermelho com "+N d.u.".
              const cx = x + b.width / 2,
                cy = top + b.height / 2,
                r = b.width / 2;
              return (
                <g key={b.id}>
                  {b.baseline && <rect x={plotLeft + b.baseline.x} y={cy + r + 1} width={b.baseline.width} height={2} fill={BASELINE} />}
                  <path
                    d={diamond(cx, cy, r)}
                    fill={b.overdue ? ALERT : b.color}
                    fillOpacity={b.measured >= 100 ? MEASURED_OPACITY : 1}
                    stroke="#fff"
                    strokeWidth={0.8}
                  />
                  {(b.late || b.critical) && <path d={diamond(cx, cy, r + 2)} fill="none" stroke={ALERT} strokeWidth={1.2} />}
                  {b.overdue > 0 && (
                    <text x={cx + r + 3} y={cy + 3} fontSize={8} fontWeight={700} fill={ALERT}>
                      +{b.overdue} d.u.
                    </text>
                  )}
                </g>
              );
            }
            const done = (b.width * b.measured) / 100;
            // O nome começa na ponta esquerda, que é a parte já medida (clara): ali a letra branca some, então
            // escurece quando metade do nome ou mais cai na parte medida.
            const ink = done >= (b.label.length * 5.2 + 6) / 2 ? INK : inkOn(b.color);
            return (
              <g key={b.id}>
                {b.baseline && (
                  <rect x={plotLeft + b.baseline.x} y={top + b.height + 1} width={b.baseline.width} height={2} fill={BASELINE} />
                )}
                <rect x={x} y={top} width={b.width} height={b.height} rx={2} fill={b.color} fillOpacity={MEASURED_OPACITY} />
                {b.measured < 100 && <rect x={x + done} y={top} width={b.width - done} height={b.height} rx={2} fill={b.color} />}
                {b.critical && (
                  <rect
                    x={x - 1}
                    y={top - 1}
                    width={b.width + 2}
                    height={b.height + 2}
                    rx={2.5}
                    fill="none"
                    stroke={ALERT}
                    strokeWidth={1.6}
                  />
                )}
                {b.label && (
                  <text x={x + 3} y={top + b.height / 2 + 3} fontSize={8.5} fontWeight={700} fill={ink}>
                    {b.label}
                  </text>
                )}
                {b.late && <circle cx={x + b.width - 3} cy={top + 3} r={3.2} fill="#fff" stroke={ALERT} strokeWidth={1.5} />}
              </g>
            );
          }),
        )}
        {/* Marcos da obra inteira: a linha tracejada por todos os locais da folha e o nome na faixa de cima. */}
        {chart.wholeWork.map(w => {
          const x = plotLeft + w.x;
          const color = w.overdue ? ALERT : w.color;
          return (
            <g key={w.id}>
              <line
                x1={x}
                y1={HEAD_H + 4}
                x2={x}
                y2={rowsBottom}
                stroke={color}
                strokeWidth={1.3}
                strokeDasharray="4 2.5"
                strokeOpacity={w.measured >= 100 ? 0.55 : 1}
              />
              <path d={diamond(x, HEAD_H + MILESTONE_STRIP_H / 2, 4)} fill={color} stroke="#fff" strokeWidth={0.8} />
              {w.label && (
                <text
                  x={x + 6}
                  y={HEAD_H + MILESTONE_STRIP_H / 2 + 3}
                  fontSize={8.5}
                  fontWeight={700}
                  fill={w.overdue || w.late ? ALERT : INK}
                >
                  {w.label}
                </text>
              )}
            </g>
          );
        })}
        {chart.measurements.map(m => (
          <g key={m.label}>
            <line
              x1={plotLeft + m.x}
              y1={rowsTop}
              x2={plotLeft + m.x}
              y2={rowsBottom}
              stroke={MEASUREMENT}
              strokeWidth={1}
              strokeDasharray="3 3"
            />
            <rect x={plotLeft + m.x - 11} y={rowsTop + 2} width={22} height={12} rx={2} fill={MEASUREMENT} />
            <text x={plotLeft + m.x} y={rowsTop + 11} fontSize={8} fontWeight={700} textAnchor="middle" fill="#fff">
              {m.label}
            </text>
          </g>
        ))}
        {chart.todayX !== undefined && (
          <g>
            <line x1={plotLeft + chart.todayX} y1={rowsTop} x2={plotLeft + chart.todayX} y2={rowsBottom} stroke={TODAY} strokeWidth={1.6} />
            <text x={plotLeft + chart.todayX + 4} y={rowsTop + 26} fontSize={8.5} fontWeight={700} fill={TODAY}>
              Hoje
            </text>
          </g>
        )}
      </g>
      {!rows.length && (
        <text x={plotLeft + PLOT_W / 2} y={HEAD_H + 40} fontSize={12} textAnchor="middle" fill={MUTED}>
          Nenhum local à vista pelos filtros da tela.
        </text>
      )}
    </svg>
  );
}

function Packages({ packages }: { packages: PrintPackage[] }) {
  const { rowH, shown } = packageRows(packages.length);
  const font = rowH >= 18 ? 10.5 : rowH >= 15 ? 9.5 : 8.5;
  const rest = packages.length - shown;
  return (
    <div className="lp-pk">
      <table aria-label="Pacotes de serviço">
        <colgroup>
          <col style={{ width: '40%' }} />
          <col style={{ width: '21%' }} />
          <col style={{ width: '21%' }} />
          <col style={{ width: '18%' }} />
        </colgroup>
        <thead>
          <tr>
            <th>Serviço</th>
            <th>Início</th>
            <th>Término</th>
            <th className="lp-r">Medido</th>
          </tr>
        </thead>
        <tbody>
          {packages.slice(0, shown).map(p => (
            <tr key={p.id} style={{ height: rowH, fontSize: font }}>
              <td>
                <i className="lp-sw" style={{ background: p.color }} />
                {p.name}
              </td>
              <td>{shortDay(p.start)}</td>
              <td>{shortDay(p.finish)}</td>
              <td className="lp-r">{pct(p.measured)}</td>
            </tr>
          ))}
          {rest > 0 && (
            <tr style={{ height: rowH, fontSize: font }}>
              <td colSpan={4} style={{ color: MUTED }}>
                e mais {rest} {rest === 1 ? 'serviço' : 'serviços'} (veja a Tabela na tela)
              </td>
            </tr>
          )}
          {!packages.length && (
            <tr style={{ height: 22, fontSize: 10.5 }}>
              <td colSpan={4} style={{ color: MUTED }}>
                Nenhum bloco à vista.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function LobPrint(props: LobPrintProps) {
  const sheets = props.chart.sheets;
  // A legenda dos marcos só entra quando a folha tem algum.
  const localMilestones = sheets.some(rows => rows.some(r => r.blocks.some(b => b.shape === 'diamond')));
  const wholeWork = props.chart.wholeWork.length > 0;
  return (
    <div className="lob-print-root" data-testid="impressao-linha-de-balanco">
      <style>{CSS}</style>
      {sheets.map((rows, index) => (
        <section key={index} className="lp-sheet" aria-label={`Folha ${index + 1} de ${sheets.length}`}>
          <header className="lp-band">
            <span className="lp-logos">
              {/* eslint-disable-next-line @next/next/no-img-element -- impressão: a imagem precisa estar no DOM, sem o carregamento preguiçoso do next/image */}
              <img src={LOB_PRINT_LOGOS[0]} alt="ATR Incorporadora" />
              <i aria-hidden />
              {/* eslint-disable-next-line @next/next/no-img-element -- idem */}
              <img src={LOB_PRINT_LOGOS[1]} alt="Takt Engenharia" className="lp-takt" />
            </span>
            <div className="lp-title">
              <b>{props.title}</b>
              <span>{props.subtitle}</span>
            </div>
            <div className="lp-stamp">
              {props.printedAt}
              {props.printedBy && (
                <>
                  <br />
                  por {props.printedBy}
                </>
              )}
            </div>
          </header>
          <div className="lp-cards">
            {props.cards.map(card => (
              <div key={card.label} className="lp-card">
                <small>{card.label}</small>
                <div>
                  <b>{card.value}</b>
                  <span className={card.alert ? 'lp-alert' : undefined}>{card.hint}</span>
                </div>
              </div>
            ))}
          </div>
          <div className="lp-meta">
            <span>{props.summary}</span>
            <span>{props.filters}</span>
          </div>
          <div className="lp-body">
            <div className="lp-chart">
              <Chart chart={props.chart} rows={rows} sheet={index} />
            </div>
            <Packages packages={props.packages} />
          </div>
          <footer className="lp-foot">
            <span className="lp-legend">
              <span>
                <i className="lp-lg" style={{ background: '#2a78d6' }} />
                Falta fazer
              </span>
              <span>
                <i className="lp-lg" style={{ background: '#2a78d6', opacity: MEASURED_OPACITY }} />
                Já medido
              </span>
              <span>
                <i className="lp-lg" style={{ border: `2px solid ${ALERT}` }} />
                Caminho crítico
              </span>
              <span>
                <i className="lp-lg" style={{ width: 9, background: '#fff', border: `1.5px solid ${ALERT}`, borderRadius: '50%' }} />
                Atrasado
              </span>
              <span>
                <i className="lp-lg" style={{ height: 3, background: BASELINE }} />
                Linha de base
              </span>
              <span>
                <i className="lp-lg" style={{ width: 2, height: 12, background: TODAY }} />
                Hoje
              </span>
              <span>
                <i className="lp-lg" style={{ width: 2, height: 12, background: MEASUREMENT }} />
                Medição
              </span>
              {localMilestones && (
                <span>
                  <svg width={10} height={10} aria-hidden="true">
                    <path d={diamond(5, 5, 4.5)} fill={MUTED} />
                  </svg>
                  Marco
                </span>
              )}
              {wholeWork && (
                <span>
                  <svg width={6} height={12} aria-hidden="true">
                    <line x1={3} x2={3} y1={0} y2={12} stroke={MUTED} strokeWidth={1.3} strokeDasharray="3 2" />
                  </svg>
                  Marco da obra inteira
                </span>
              )}
            </span>
            <span>
              Obra 360 · Linha de Balanço · Folha {index + 1} de {sheets.length}
            </span>
          </footer>
        </section>
      ))}
    </div>
  );
}
