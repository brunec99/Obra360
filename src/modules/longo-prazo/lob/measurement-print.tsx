'use client';
import { formatDate, formatTimestamp } from '@/shared/format';
import { formatIdp, IDP_CURRENT_HINT, IDP_CURRENT_LABEL, idpTone } from '@/domain/lob-performance';
import { LOB_PRINT_LOGOS } from './lob-print';
import { blockPct, signedPp, type MeasurementReport, type ReportPoint } from './measurement-report';

/** A folha do botão "Gerar PDF" das Medições (10/12/2026, pedido do Jonatan): A4 em pé, no mesmo padrão da
 * impressão da Linha de Balanço (faixa azul com os logos). A visão Medições põe este componente direto no
 * <body> enquanto imprime; na impressão o resto da página some e só o relatório sai; na tela ele nunca
 * aparece. As contas ficam em `measurement-report.ts`.
 *
 * Marco (16/12/2026, pedido da Giovanna, regra 20 do modelo): a linha do marco não tem percentual; as colunas de
 * previsto a desvio dão lugar à situação ("Cumprido em dd/mm", "não cumprido", "a cumprir").
 *
 * Sem linha de base manual (22/12/2026, regra do usuário: o IDP é contra a linha de base) a evolução sai sem as
 * colunas do IDP, e o planejado vira "Prev." (o previsto pelo cronograma atual). */

const INK = '#1f2f3d';
const MUTED = '#59738a';
const LINE = '#c4d3df';
const REAL = '#1a719f';
const PLANNED = '#8ea4b7';
const TONE_COLOR = { good: '#047857', warn: '#b45309', bad: '#be123c' } as const;
/** Linhas da tabela de evolução; o gráfico ao lado mostra todas. */
const SERIES_ROWS = 10;

/** Texto entre aspas no `content` do CSS: sem aspas nem barras que fechem a string. */
const cssText = (text: string) => text.replace(/["\\\n\r]/g, ' ');

function css(footer: string) {
  return `
@page {
  size: A4 portrait;
  margin: 10mm 10mm 13mm;
  @bottom-left { content: "${cssText(footer)}"; font: 7.5pt Arial, Helvetica, sans-serif; color: ${MUTED}; }
  @bottom-right { content: "Página " counter(page) " de " counter(pages); font: 7.5pt Arial, Helvetica, sans-serif; color: ${MUTED}; }
}
.mp-print-root { display: none; }
@media print {
  html, body { height: auto !important; min-height: 0 !important; overflow: visible !important; background: #fff !important; }
  body > *:not(.mp-print-root) { display: none !important; }
  .mp-print-root { display: block; }
}
.mp-print-root, .mp-print-root * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.mp-print-root { font-family: Arial, Helvetica, sans-serif; color: ${INK}; background: #fff; font-size: 10px; }
.mp-band { display: grid; grid-template-columns: auto 1fr; align-items: center; gap: 14px; background: #1a719f; color: #fff; border-radius: 3px; padding: 8px 12px; }
.mp-logos { display: inline-flex; align-items: center; gap: 9px; background: #fff; border-radius: 6px; padding: 4px 9px; }
.mp-logos img { height: 24px; width: auto; display: block; }
.mp-logos img.mp-takt { height: 33px; margin: -5px -7px; }
.mp-logos i { width: 1px; height: 22px; background: #cbd5e1; }
.mp-title { display: grid; gap: 3px; min-width: 0; }
.mp-title b { font-size: 15px; }
.mp-title span { font-size: 10px; opacity: .92; }
.mp-stamp { margin-top: 4px; display: flex; justify-content: space-between; gap: 12px; font-size: 9px; color: ${MUTED}; }
.mp-draft { margin-top: 6px; border: 1px solid #f5c26b; background: #fff7e6; color: #92400e; border-radius: 3px; padding: 5px 8px; font-weight: 700; }
.mp-cards { margin-top: 8px; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
.mp-card { border: 1px solid ${LINE}; border-radius: 4px; padding: 6px 9px; }
.mp-card small { display: block; font-size: 9px; color: ${MUTED}; }
.mp-card b { display: block; font-size: 18px; font-variant-numeric: tabular-nums; margin-top: 1px; }
.mp-card span { display: block; font-size: 9px; color: ${MUTED}; }
.mp-card span.mp-card-note { font-size: 8.5px; margin-top: 1px; }
.mp-basis { margin-top: 5px; font-size: 8.5px; color: ${MUTED}; }
.mp-section { margin-top: 12px; }
.mp-section h2 { font-size: 11.5px; margin: 0 0 5px; padding-bottom: 3px; border-bottom: 1.5px solid ${INK}; break-after: avoid; page-break-after: avoid; }
.mp-evolution { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr); gap: 10px; align-items: start; break-inside: avoid; page-break-inside: avoid; }
.mp-evolution.mp-evolution-wide { grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); }
.mp-chart { border: 1px solid ${LINE}; border-radius: 3px; padding: 4px 4px 2px; }
.mp-chart svg { display: block; width: 100%; height: auto; }
.mp-legend { display: flex; gap: 12px; font-size: 8.5px; color: ${MUTED}; padding: 0 4px 2px; }
.mp-legend i { display: inline-block; width: 16px; height: 0; vertical-align: 3px; margin-right: 4px; }
table.mp-table { border-collapse: collapse; width: 100%; table-layout: fixed; }
.mp-table th { background: #f1f5f8; text-align: left; font-size: 8.5px; font-weight: 700; padding: 4px 4px; border-bottom: 1px solid ${LINE}; vertical-align: bottom; }
.mp-table td { padding: 3px 4px; border-bottom: 1px solid #e6edf3; font-variant-numeric: tabular-nums; vertical-align: top; }
.mp-table thead { display: table-header-group; }
.mp-table tr { break-inside: avoid; page-break-inside: avoid; }
.mp-table .mp-r { text-align: right; }
.mp-table tr.mp-current td { background: #eef6fb; font-weight: 700; }
.mp-table tr.mp-local td { background: #f8fafc; font-weight: 700; font-size: 9.5px; padding-top: 5px; border-bottom: 1px solid ${LINE}; }
.mp-sw { display: inline-block; width: 8px; height: 8px; border-radius: 2px; vertical-align: 0; margin-right: 5px; }
.mp-muted { color: ${MUTED}; }
.mp-note { margin-top: 3px; font-size: 8.5px; color: ${MUTED}; }
.mp-photo-group { margin-top: 8px; break-inside: avoid; page-break-inside: avoid; }
.mp-photo-group h3 { font-size: 10px; margin: 0; }
.mp-photo-group p { margin: 1px 0 4px; font-size: 8.5px; color: ${MUTED}; }
.mp-photos { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.mp-photos figure { margin: 0; break-inside: avoid; page-break-inside: avoid; }
.mp-photos img, .mp-photos .mp-missing { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; display: block; border: 1px solid #d6dde3; border-radius: 2px; }
.mp-photos .mp-missing { display: flex; align-items: center; justify-content: center; color: ${MUTED}; font-size: 8.5px; background: #f8fafc; }
.mp-photos figcaption { font-size: 8px; color: ${MUTED}; margin-top: 2px; }
.mp-empty { color: ${MUTED}; font-size: 9.5px; padding: 6px 0; }
`;
}

const pct = (value: number) => `${value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const shortDay = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(2, 4)}`;
const deviationColor = (value?: number) =>
  value === undefined ? undefined : value < -0.05 ? TONE_COLOR.bad : value > 0.05 ? TONE_COLOR.good : undefined;

/** Realizado × planejado acumulados, um ponto por medição salva (e a do relatório). Eixo X por medição, não
 * por data: medições a intervalos diferentes continuam legíveis. */
function EvolutionChart({ series, plannedLabel }: { series: ReportPoint[]; plannedLabel: string }) {
  const W = 430;
  const H = 176;
  const left = 34;
  const right = 46;
  const top = 12;
  const bottom = 30;
  const plotW = W - left - right;
  const plotH = H - top - bottom;
  const peak = Math.max(0, ...series.flatMap(p => [p.real, p.planned]));
  const yMax = Math.max(10, Math.ceil((peak + 2) / 10) * 10);
  const x = (i: number) => (series.length === 1 ? left + plotW / 2 : left + (plotW * i) / (series.length - 1));
  const y = (value: number) => top + plotH - (plotH * Math.min(value, yMax)) / yMax;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(f => Math.round(yMax * f));
  const every = Math.max(1, Math.ceil(series.length / 12));
  const line = (key: 'real' | 'planned') => series.map((p, i) => `${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join(' ');
  const last = series.at(-1);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Avanço físico realizado e ${plannedLabel} por medição`}>
      {ticks.map(t => (
        <g key={t}>
          <line x1={left} x2={W - right} y1={y(t)} y2={y(t)} stroke={t === 0 ? LINE : '#eef3f7'} />
          <text x={left - 5} y={y(t) + 3} fontSize={8.5} textAnchor="end" fill={MUTED}>
            {t}%
          </text>
        </g>
      ))}
      {series.map((p, i) =>
        i % every === 0 || i === series.length - 1 ? (
          <g key={p.number}>
            <text x={x(i)} y={H - bottom + 12} fontSize={8.5} fontWeight={700} textAnchor="middle" fill={p.current ? REAL : INK}>
              M{p.number}
            </text>
            <text x={x(i)} y={H - bottom + 22} fontSize={7.5} textAnchor="middle" fill={MUTED}>
              {p.date.slice(8, 10)}/{p.date.slice(5, 7)}
            </text>
          </g>
        ) : null,
      )}
      {series.length > 1 && (
        <>
          <polyline points={line('planned')} fill="none" stroke={PLANNED} strokeWidth={1.6} strokeDasharray="4 3" />
          <polyline points={line('real')} fill="none" stroke={REAL} strokeWidth={2} />
        </>
      )}
      {series.map((p, i) => (
        <g key={`d${p.number}`}>
          <circle cx={x(i)} cy={y(p.planned)} r={2.2} fill="#fff" stroke={PLANNED} strokeWidth={1.4} />
          <circle cx={x(i)} cy={y(p.real)} r={p.current ? 3.6 : 2.6} fill={REAL} stroke="#fff" strokeWidth={p.current ? 1.2 : 0} />
        </g>
      ))}
      {last && (
        <>
          <text
            x={x(series.length - 1) + 6}
            y={y(last.real) + (last.real >= last.planned ? -3 : 9)}
            fontSize={9}
            fontWeight={700}
            fill={REAL}
          >
            {pct(last.real)}
          </text>
          <text x={x(series.length - 1) + 6} y={y(last.planned) + (last.real >= last.planned ? 9 : -3)} fontSize={8.5} fill={MUTED}>
            {pct(last.planned)}
          </text>
        </>
      )}
    </svg>
  );
}

/** Larguras da tabela de evolução. Com o IDP sobre o previsto (12/12/2026) entra uma coluna, e a grade da
 * evolução dá um pouco mais de largura à tabela (`mp-evolution-wide`), para "10/12/26" e "100,0%" caberem. Sem
 * linha de base manual (22/12/2026) sai também a coluna do IDP. */
const SERIES_COLUMNS = [13, 17, 15, 15, 14, 11, 15];
const SERIES_COLUMNS_WITH_CURRENT = [10, 15, 13, 13, 12, 10, 13, 14];
const SERIES_COLUMNS_WITHOUT_IDP = [14, 19, 17, 17, 16, 17];

function EvolutionTable({ series, withIdp, withIdpCurrent }: { series: ReportPoint[]; withIdp: boolean; withIdpCurrent: boolean }) {
  const shown = series.slice(-SERIES_ROWS).reverse();
  const hidden = series.length - shown.length;
  const columns = !withIdp ? SERIES_COLUMNS_WITHOUT_IDP : withIdpCurrent ? SERIES_COLUMNS_WITH_CURRENT : SERIES_COLUMNS;
  return (
    <div>
      <table className="mp-table" aria-label="Evolução por medição">
        <colgroup>
          {columns.map((width, i) => (
            <col key={i} style={{ width: `${width}%` }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <th>Med.</th>
            <th>Data</th>
            <th className="mp-r">Real</th>
            <th className="mp-r">{withIdp ? 'Plan.' : 'Prev.'}</th>
            <th className="mp-r">Desvio</th>
            {withIdp && <th className="mp-r">IDP</th>}
            {withIdpCurrent && (
              <th className="mp-r" title={`${IDP_CURRENT_LABEL}: ${IDP_CURRENT_HINT}`}>
                IDP s/ prev.
              </th>
            )}
            <th className="mp-r">Avanço</th>
          </tr>
        </thead>
        <tbody>
          {shown.map(p => {
            const tone = p.idp !== undefined ? idpTone(p.idp) : undefined;
            return (
              <tr key={p.number} className={p.current ? 'mp-current' : undefined}>
                <td>
                  M{p.number}
                  {p.draft ? '*' : ''}
                </td>
                <td>{shortDay(p.date)}</td>
                <td className="mp-r">{pct(p.real)}</td>
                <td className="mp-r">{pct(p.planned)}</td>
                <td className="mp-r" style={{ color: deviationColor(p.deviation) }}>
                  {signedPp(p.deviation, true).replace(' pp', '')}
                </td>
                {withIdp && (
                  <td className="mp-r" style={{ color: tone ? TONE_COLOR[tone] : undefined }}>
                    {p.idp !== undefined ? formatIdp(p.idp) : '—'}
                  </td>
                )}
                {withIdpCurrent && (
                  // Dado secundário: sem a cor da faixa, que é só do IDP da linha de base.
                  <td className="mp-r" style={{ color: MUTED }}>
                    {p.idpCurrent !== undefined ? formatIdp(p.idpCurrent) : '—'}
                  </td>
                )}
                <td className="mp-r">{p.gain !== undefined ? signedPp(p.gain, true).replace(' pp', '') : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mp-note">
        Desvio e avanço em pontos percentuais.
        {withIdpCurrent ? ` IDP sobre a linha de base; IDP s/ prev. = ${IDP_CURRENT_LABEL}.` : ''}
        {withIdp ? '' : ' Prev. = previsto pelo cronograma atual; sem linha de base manual, não há IDP.'}
        {hidden > 0 ? ` As ${hidden} medições mais antigas estão só no gráfico.` : ''}
        {series.some(p => p.draft) ? ' * Medição em aberto.' : ''}
      </p>
    </div>
  );
}

export function MeasurementPrint({ report, printedAt, printedBy }: { report: MeasurementReport; printedAt: string; printedBy?: string }) {
  const footer = `Obra 360 · ${report.title}`;
  return (
    <div className="mp-print-root" data-testid="pdf-medicao">
      <style>{css(footer)}</style>
      <header className="mp-band">
        <span className="mp-logos">
          {/* eslint-disable-next-line @next/next/no-img-element -- impressão: a imagem precisa estar no DOM, sem o carregamento preguiçoso do next/image */}
          <img src={LOB_PRINT_LOGOS[0]} alt="ATR Incorporadora" />
          <i aria-hidden />
          {/* eslint-disable-next-line @next/next/no-img-element -- idem */}
          <img src={LOB_PRINT_LOGOS[1]} alt="Takt Engenharia" className="mp-takt" />
        </span>
        <div className="mp-title">
          <b>{report.title}</b>
          <span>{report.subtitle}</span>
        </div>
      </header>
      <div className="mp-stamp">
        <span>
          {printedAt}
          {printedBy ? ` por ${printedBy}` : ''}
        </span>
        <span>
          {report.counts.rows} {report.counts.rows === 1 ? 'bloco' : 'blocos'} na medição · {report.counts.launched} lançados ·{' '}
          {report.counts.photos} {report.counts.photos === 1 ? 'foto' : 'fotos'}
        </span>
      </div>
      {report.draft && <p className="mp-draft">Rascunho: esta medição está em aberto e os números ainda podem mudar até ela ser salva.</p>}
      <div className="mp-cards">
        {report.cards.map(card => (
          <div key={card.label} className="mp-card">
            <small>{card.label}</small>
            <b style={{ color: card.valueTone ? TONE_COLOR[card.valueTone] : undefined }}>{card.value}</b>
            <span style={{ color: card.hintTone ? TONE_COLOR[card.hintTone] : undefined }}>{card.hint}</span>
            {card.note && <span className="mp-card-note">{card.note}</span>}
          </div>
        ))}
      </div>
      <p className="mp-basis">{report.basis}.</p>

      <section className="mp-section">
        <h2>Evolução por medição</h2>
        {report.series.length ? (
          <div className={report.withIdpCurrent ? 'mp-evolution mp-evolution-wide' : 'mp-evolution'}>
            <div className="mp-chart">
              <div className="mp-legend">
                <span>
                  <i style={{ borderTop: `2px solid ${REAL}` }} />
                  Realizado acumulado
                </span>
                <span>
                  <i style={{ borderTop: `1.6px dashed ${PLANNED}` }} />
                  {report.withIdp ? 'Planejado acumulado' : 'Previsto acumulado'}
                </span>
              </div>
              <EvolutionChart series={report.series} plannedLabel={report.withIdp ? 'planejado' : 'previsto'} />
            </div>
            <EvolutionTable series={report.series} withIdp={report.withIdp} withIdpCurrent={report.withIdpCurrent} />
          </div>
        ) : (
          <p className="mp-empty">A obra ainda não tem blocos para medir.</p>
        )}
      </section>

      <section className="mp-section">
        <h2>Serviços da medição</h2>
        {report.groups.length ? (
          <table className="mp-table" aria-label="Serviços da medição">
            <colgroup>
              <col style={{ width: '25%' }} />
              <col style={{ width: '8%' }} />
              <col style={{ width: '8%' }} />
              <col style={{ width: '8.5%' }} />
              <col style={{ width: '8%' }} />
              <col style={{ width: '8%' }} />
              <col style={{ width: '9%' }} />
              <col style={{ width: '9%' }} />
              <col style={{ width: '16.5%' }} />
            </colgroup>
            <thead>
              <tr>
                <th>Serviço</th>
                <th className="mp-r">Previsto</th>
                <th className="mp-r">Anterior</th>
                <th className="mp-r">Realizado</th>
                <th className="mp-r">Avanço</th>
                <th className="mp-r">Desvio</th>
                <th>Início real</th>
                <th>Término real</th>
                <th>Observação</th>
              </tr>
            </thead>
            {report.groups.map((group, index) => (
              <tbody key={`${group.local}-${index}`}>
                <tr className="mp-local">
                  <td colSpan={9}>{group.local}</td>
                </tr>
                {group.rows.map(row =>
                  row.milestone ? (
                    <tr key={row.id}>
                      <td>
                        <i className="mp-sw" style={{ background: row.color, transform: 'rotate(45deg) scale(.8)' }} />
                        {row.service} <span className="mp-muted">(marco)</span>
                      </td>
                      <td colSpan={5} style={{ fontWeight: 700, color: row.metOn ? undefined : row.late ? TONE_COLOR.bad : MUTED }}>
                        {row.status}
                      </td>
                      <td colSpan={2}>{row.metOn ? shortDay(row.metOn) : '—'}</td>
                      <td style={{ color: row.late ? TONE_COLOR.bad : MUTED }}>{row.remark}</td>
                    </tr>
                  ) : (
                    <tr key={row.id}>
                      <td>
                        <i className="mp-sw" style={{ background: row.color }} />
                        {row.service}
                      </td>
                      <td className="mp-r">{blockPct(row.planned)}</td>
                      <td className="mp-r">{blockPct(row.previous)}</td>
                      <td className="mp-r" style={{ fontWeight: 700 }}>
                        {row.value !== undefined ? blockPct(row.value) : <span className="mp-muted">—</span>}
                      </td>
                      <td className="mp-r">{row.gain !== undefined ? signedPp(row.gain).replace(' pp', '') : '—'}</td>
                      <td className="mp-r" style={{ color: deviationColor(row.deviation) }}>
                        {row.deviation !== undefined ? signedPp(row.deviation).replace(' pp', '') : '—'}
                      </td>
                      <td>{row.actualStart ? shortDay(row.actualStart) : '—'}</td>
                      <td>{row.actualFinish ? shortDay(row.actualFinish) : '—'}</td>
                      <td style={{ color: row.late ? TONE_COLOR.bad : MUTED }}>
                        {[row.late ? 'atrasado' : '', row.remark].filter(Boolean).join(' · ')}
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            ))}
          </table>
        ) : (
          <p className="mp-empty">Nenhum bloco nesta medição.</p>
        )}
        <p className="mp-note">
          Previsto até {formatDate(report.date)}, anterior (medição salva antes desta), realizado acumulado lançado nesta medição; avanço e
          desvio em pontos percentuais.
        </p>
      </section>

      <section className="mp-section">
        <h2>Fotos da medição</h2>
        {report.photoGroups.length ? (
          report.photoGroups.map(group => (
            <div key={group.id} className="mp-photo-group">
              <h3>{group.title}</h3>
              <p>{group.caption}</p>
              <div className="mp-photos">
                {group.photos.map((photo, i) => (
                  <figure key={photo.id}>
                    {photo.src ? (
                      // eslint-disable-next-line @next/next/no-img-element -- URL assinada do Storage, que expira: não passa pelo otimizador.
                      <img src={photo.src} alt={`${group.title}, foto ${i + 1}`} />
                    ) : (
                      <div className="mp-missing">foto indisponível</div>
                    )}
                    <figcaption>
                      Foto {i + 1} de {group.photos.length} · {formatTimestamp(photo.takenAt)}
                    </figcaption>
                  </figure>
                ))}
              </div>
            </div>
          ))
        ) : (
          <p className="mp-empty">Nenhuma foto nesta medição.</p>
        )}
      </section>
    </div>
  );
}
