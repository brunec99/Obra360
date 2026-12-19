'use client';
import type { CostSnapshotSummary } from '@/domain/cost-control-types';
import { formatDate } from '@/shared/format';
import { brasiliaTime, cpiText, cutLabel, historyAscending, moneyShort } from './cost-format';
import { ROW_TH, TableBox, TD, TD_NUM, TH, TH_NUM } from './cost-ui';

/** "Semana a semana" da aba 2.1 (19/12/2026, regra 6): cada leitura do Sienge grava a foto do dia. A partir da segunda
 * foto, o gráfico de orçado × tendência por foto; a tabela fica sempre embaixo (é ela a leitura exata do gráfico). */

const BUDGET_COLOR = '#64748b';
const FORECAST_COLOR = '#1a719f';
const INK = '#334155';
const GRID = '#e2e8f0';

/** Duas linhas (orçado tracejado, tendência cheia), um ponto por foto. O eixo não começa no zero: as duas ficam na mesma
 * faixa de dezenas de milhões e a diferença entre elas é o que interessa. */
function TrendChart({ photos }: { photos: CostSnapshotSummary[] }) {
  const W = 720;
  const H = 210;
  const left = 64;
  const right = 32;
  const top = 14;
  const bottom = 30;
  const plotW = W - left - right;
  const plotH = H - top - bottom;
  const values = photos.flatMap(p => [p.totals.budget, p.totals.forecast]);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = Math.max((high - low) * 0.15, high * 0.01, 1);
  const yMin = Math.max(0, low - pad);
  const yMax = high + pad;
  const x = (i: number) => (photos.length === 1 ? left + plotW / 2 : left + (plotW * i) / (photos.length - 1));
  const y = (value: number) => top + plotH - (plotH * (value - yMin)) / (yMax - yMin);
  const ticks = [0, 1 / 3, 2 / 3, 1].map(f => yMin + (yMax - yMin) * f);
  const every = Math.max(1, Math.ceil(photos.length / 10));
  const line = (pick: (p: CostSnapshotSummary) => number) => photos.map((p, i) => `${x(i).toFixed(1)},${y(pick(p)).toFixed(1)}`).join(' ');
  return (
    <figure className="m-0 space-y-1.5">
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600" aria-hidden>
        <span className="inline-flex items-center gap-1.5">
          <svg width="18" height="6">
            <line x1="0" x2="18" y1="3" y2="3" stroke={BUDGET_COLOR} strokeWidth="2" strokeDasharray="4 3" />
          </svg>
          Orçado
        </span>
        <span className="inline-flex items-center gap-1.5">
          <svg width="18" height="6">
            <line x1="0" x2="18" y1="3" y2="3" stroke={FORECAST_COLOR} strokeWidth="2" />
          </svg>
          Tendência
        </span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block h-auto w-full max-w-[760px]"
        role="img"
        aria-label={`Orçado e tendência por foto: ${photos
          .map(p => `${formatDate(p.takenOn)}, orçado ${moneyShort(p.totals.budget)}, tendência ${moneyShort(p.totals.forecast)}`)
          .join('; ')}`}
      >
        {ticks.map(t => (
          <g key={t}>
            <line x1={left} x2={W - right} y1={y(t)} y2={y(t)} stroke={GRID} />
            <text x={left - 6} y={y(t) + 4} fontSize={11} textAnchor="end" fill={INK}>
              {moneyShort(t).replace('R$ ', '')}
            </text>
          </g>
        ))}
        {photos.map((p, i) =>
          i % every === 0 || i === photos.length - 1 ? (
            <text key={p.takenOn} x={x(i)} y={H - 10} fontSize={11} textAnchor="middle" fill={INK}>
              {formatDate(p.takenOn).slice(0, 5)}
            </text>
          ) : null,
        )}
        <polyline points={line(p => p.totals.budget)} fill="none" stroke={BUDGET_COLOR} strokeWidth={2} strokeDasharray="5 4" />
        <polyline points={line(p => p.totals.forecast)} fill="none" stroke={FORECAST_COLOR} strokeWidth={2} />
        {photos.map((p, i) => (
          <g key={p.takenOn}>
            <circle cx={x(i)} cy={y(p.totals.budget)} r={4} fill={BUDGET_COLOR} stroke="#fff" strokeWidth={2}>
              <title>{`${formatDate(p.takenOn)} · orçado ${moneyShort(p.totals.budget)}`}</title>
            </circle>
            <circle cx={x(i)} cy={y(p.totals.forecast)} r={4} fill={FORECAST_COLOR} stroke="#fff" strokeWidth={2}>
              <title>{`${formatDate(p.takenOn)} · tendência ${moneyShort(p.totals.forecast)}`}</title>
            </circle>
          </g>
        ))}
      </svg>
    </figure>
  );
}

export function HistorySection({ history, nextReading }: { history: readonly CostSnapshotSummary[]; nextReading: string }) {
  const photos = historyAscending(history);
  return (
    <section data-tour="custos-semanal" aria-labelledby="custos-semanal-titulo" className="panel space-y-3 p-5">
      <h2 id="custos-semanal-titulo" className="text-base font-bold text-slate-900">
        Semana a semana
      </h2>
      <p className="text-[13px] leading-relaxed text-slate-600">
        Cada leitura grava uma foto do dia. O gráfico de orçado × tendência aparece a partir da segunda foto.
      </p>
      {photos.length >= 2 && <TrendChart photos={photos} />}
      <TableBox label="Fotos semanais do controle de custos">
        <table className="w-full min-w-[640px] border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr>
              <th scope="col" className={`${TH} w-[22%]`}>
                Foto
              </th>
              <th scope="col" className={TH}>
                Corte
              </th>
              <th scope="col" className={TH_NUM}>
                Orçado
              </th>
              <th scope="col" className={TH_NUM}>
                Realizado até o corte
              </th>
              <th scope="col" className={TH_NUM}>
                Tendência
              </th>
              <th scope="col" className={TH_NUM}>
                IDC
              </th>
            </tr>
          </thead>
          <tbody>
            {photos.map(p => (
              <tr key={`${p.takenOn}|${p.readAt}`}>
                <th scope="row" className={ROW_TH}>
                  {formatDate(p.takenOn)}
                  <span className="block text-[11px] font-normal text-slate-500">lida às {brasiliaTime(p.readAt)}</span>
                </th>
                <td className={TD}>{cutLabel(p)}</td>
                <td className={TD_NUM}>{moneyShort(p.totals.budget)}</td>
                <td className={TD_NUM}>{moneyShort(p.totals.actualAtCut)}</td>
                <td className={TD_NUM}>{moneyShort(p.totals.forecast)}</td>
                <td className={TD_NUM}>{cpiText(p.totals.cpi)}</td>
              </tr>
            ))}
            <tr>
              <th scope="row" className={`${ROW_TH} font-normal text-slate-500`}>
                Próxima: {nextReading}
              </th>
              <td className={`${TD} text-slate-500`}>automática</td>
              {[0, 1, 2, 3].map(i => (
                <td key={i} className={`${TD_NUM} text-slate-500`}>
                  —
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </TableBox>
    </section>
  );
}
