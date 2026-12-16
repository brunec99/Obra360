import {
  LOB_NEXT_MILESTONES,
  milestoneLineText,
  milestonePlace,
  milestoneStatusText,
  milestoneTone,
  type LobMilestoneLine,
  type LobMilestoneSummary,
} from '@/domain/lob-milestone-report';
import { dayMonth, plural } from '../model';

/** "Próximos marcos" da Linha de Balanço nos dashboards (16/12/2026, pedido da Giovanna, regra 20 do modelo "Cenários
 * e mais na Linha de Balanço": "Os próximos marcos de cada obra entram no Dashboard geral, na aba 0, no PDF e na
 * Claudia"). Um arquivo à parte porque a aba 0 (`panels.tsx`) e o Dashboard geral (`portfolio/extras-charts.tsx`) usam
 * a mesma lista, e os dois já importam um do outro em sentidos diferentes. A conta é a de `lob-milestone-report.ts`,
 * a mesma da Claudia e do resumo de sábado.
 *
 * Cada linha, no molde dos marcos do médio prazo (`.dsh-marks`): o dia, o nome com o local ou "Obra inteira" e o
 * prazo, e a situação num selo ("sem prazo", "dentro do prazo", "N d.u. além do prazo", "atrasado N d.u." ou
 * "cumprido em dd/mm"). Até cinco por obra (`LOB_NEXT_MILESTONES`), depois "e mais N". Marco não pesa no avanço, no
 * IDP nem na Curva S: nada daqui muda um percentual. */

/** "6 marcos · 2 cumpridos · 1 atrasado". */
export function milestoneCountsText(summary: LobMilestoneSummary): string {
  return [
    plural(summary.total, 'marco', 'marcos'),
    plural(summary.met, 'cumprido', 'cumpridos'),
    ...(summary.late ? [plural(summary.late, 'atrasado', 'atrasados')] : []),
  ].join(' · ');
}

/** O texto do meio: "Fim da estrutura · Obra inteira · prazo 18/12". */
const middleText = (line: LobMilestoneLine) =>
  [line.name, milestonePlace(line), line.deadline ? `prazo ${dayMonth(line.deadline)}` : ''].filter(Boolean).join(' · ');

export function MilestoneMarks({ lines }: { lines: readonly LobMilestoneLine[] }) {
  return (
    <div className="dsh-marks">
      {lines.map(line => (
        <div key={line.activityId}>
          <span className="dt">{dayMonth(line.date)}</span>
          <span className="txt" title={milestoneLineText(line)}>
            {middleText(line)}
          </span>
          <span className={`dsh-tag ${milestoneTone(line)}`}>{milestoneStatusText(line)}</span>
        </div>
      ))}
    </div>
  );
}

/** Sem marco em aberto: todos cumpridos. */
export function NoOpenMilestones({ summary }: { summary: LobMilestoneSummary }) {
  return (
    <p className="dsh-empty">
      {summary.total === 1 ? 'O marco da obra já foi cumprido.' : `Os ${summary.total} marcos da obra já foram cumpridos.`}
    </p>
  );
}

/** A legenda: o que sobrou da lista ("e mais N marcos em aberto") e, com `periodIn` ("na semana", "no período"), os
 * cumpridos nele, até cinco com o nome (um marco em vinte locais não vira um parágrafo). Uma frase por parte; nenhuma
 * quando não há o que dizer. O PDF do Dashboard geral estima a altura pelo tamanho delas. */
export function milestonesLegendParts(summary: LobMilestoneSummary, periodIn?: string): string[] {
  const met = periodIn ? (summary.metInPeriod ?? []) : [];
  const shown = met.slice(0, LOB_NEXT_MILESTONES);
  return [
    summary.more > 0 ? `e mais ${plural(summary.more, 'marco em aberto', 'marcos em aberto')}` : '',
    met.length
      ? `Cumpridos ${periodIn}: ${shown
          .map(line => `${line.name} · ${milestonePlace(line)}${line.metDate ? ` (${dayMonth(line.metDate)})` : ''}`)
          .join('; ')}${met.length > shown.length ? ` e mais ${met.length - shown.length}` : ''}.`
      : '',
  ].filter(Boolean);
}
export function MilestonesLegend({ summary, periodIn }: { summary: LobMilestoneSummary; periodIn?: string }) {
  const parts = milestonesLegendParts(summary, periodIn);
  if (!parts.length) return null;
  return (
    <p className="dsh-legend">
      {parts.map(part => (
        <span key={part}>{part}</span>
      ))}
    </p>
  );
}

/** Os próximos marcos de uma obra, o "e mais N" e os cumpridos no período. */
export function LobNextMilestones({ summary, periodIn }: { summary: LobMilestoneSummary; periodIn?: string }) {
  return (
    <>
      {summary.next.length ? <MilestoneMarks lines={summary.next} /> : <NoOpenMilestones summary={summary} />}
      <MilestonesLegend summary={summary} periodIn={periodIn} />
    </>
  );
}
