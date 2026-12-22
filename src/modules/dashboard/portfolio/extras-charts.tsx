'use client';
import { Fragment, useState, type ReactNode } from 'react';
import Link from 'next/link';
import {
  DAILY_EQUIPMENT_STATUS,
  DAILY_EQUIPMENT_STATUS_LABEL,
  DAILY_SHIFT_KEYS,
  DAILY_SHIFT_LABEL,
  DAILY_WEATHER_KEYS,
  DAILY_WEATHER_LABEL,
  type DailyEquipmentStatus,
  type DailyWeather,
} from '@/domain/daily-report';
import { FREQUENCY_LABEL } from '@/domain/equipment-checklist';
import { formatMonths } from '@/domain/lob';
import { lobDurationsText } from '@/domain/lob-agent-summary';
import { IDP_CURRENT_HINT, IDP_CURRENT_LABEL } from '@/domain/lob-performance';
import { PENDING_TAG_NAMES } from '@/domain/pending-board';
import { checklistFillPath, formatDate, workPath } from '@/shared/format';
import { seriesColor } from '@/shared/palette';
import { Legend } from '../charts';
import {
  blockDurations,
  CREW_SCOPE,
  crewShareLabel,
  crewSummaryText,
  crewTone,
  DAILY_NO_RESPONSIBLE,
  DAILY_REMINDER_TIMES,
  dailyResponsiblesText,
  dailyWithoutResponsible,
  idpCurrentView,
} from '../extras/extras-summary';
import { LobNextMilestones, milestoneCountsText } from '../extras/lob-milestones';
import { dayMonth, pct, plural, signedPoints } from '../model';
import {
  appropriatedShare,
  checklistOnTime,
  costDeviationTone,
  COVERAGE_LABEL,
  coverageText,
  coverageTone,
  idpLabel,
  idpToneOf,
  loadedBudget,
  missingText,
  reais,
  SERVICES_SHOWN,
  signedReais,
} from './extras';
import { PILLAR_LABEL, PILLAR_TONE_LABEL } from './pillars';
import { Dash, Name, toneText, type ChartVariant } from './portfolio-charts';
import type { DailyResponsiblesBlock, RestrictionTagCount, WorkdayCoverage } from '../extras/types';
import type {
  PillarCell,
  PortfolioCardOwners,
  PortfolioContractors,
  PortfolioCrewRank,
  PortfolioCrewSeries,
  PortfolioDailyCrewRow,
  PortfolioDailyCrewTotals,
  PortfolioDailyEquipment,
  PortfolioDailyEvents,
  PortfolioPillars,
  PortfolioRestrictionTag,
  PortfolioRow,
  PortfolioServiceList,
  PortfolioServices,
  PortfolioTotals,
  PortfolioUnmeasured,
  PortfolioWork,
} from './types';

/** Os quadros de 12/11/2026 no Dashboard geral (modelo aprovado "Dashboards completos e resumo semanal", regras 4
 * a 8), na tela e no papel: uma linha por obra em cada módulo, como os quadros de 04/11 (`.pf-rows`), mais
 * "Serviços medidos em mais de uma obra", os responsáveis com mais cards vencidos e, desde 01/12/2026, os cards em
 * aberto por etiqueta (MAT, MO, SST, Método). Só leem `PortfolioData`;
 * nada se calcula aqui além de escalar barras. Estado sempre com cor e texto. Nenhum valor em reais.
 *
 * Desde 01/12/2026 (premissa do usuário: "adicione ao dashboard geral TODOS os campos que existam"): homens-dia e
 * observações no histograma e na produtividade, a série do efetivo empilhada por obra, as tabelas completas
 * (empresas, funções, serviços medidos, empreiteiros, serviços a medir) e o quadro do Diário de Obra (3.4:
 * diários, clima, turnos, atividades, ocorrências, equipamentos e fotos). As tabelas longas recebem `limit`: na
 * tela mostram as `LONG_LIST_SHOWN` primeiras e o botão "Ver todas (N)"; no PDF (sem `limit`) saem todas, em
 * pedaços que a impressão distribui pelas folhas. Os quadros por obra aceitam `withTotal={false}` para o PDF
 * repetir só no último pedaço a linha "Todas". `ListTable` e `ListColumn` são exportados desde 03/12/2026 para as
 * tabelas da lista de presença (`presence-charts.tsx`). */

const int = (value: number) => Math.round(value).toLocaleString('pt-BR');
const decimal = (value: number) =>
  value.toLocaleString('pt-BR', { minimumFractionDigits: value < 100 ? 1 : 0, maximumFractionDigits: value < 100 ? 1 : 0 });
const clamp = (value: number) => Math.max(0, Math.min(100, value));

const OWN = '#1c5cab';
const CONTRACTOR = '#8cc6e4';
const MEASURED = '#2a78d6';
const PENDING = '#cde2fb';
const TODO = '#cde2fb';
const DOING = '#2a78d6';
const PAUSED = '#f5a524';
const REAL = '#1c5cab';
const PLANNED = '#b7d3f6';
const ON_TIME = '#10b981';
const LATE = '#be123c';

function CoverageTag({ coverage, what = 'lançamento' }: { coverage: WorkdayCoverage; what?: string }) {
  const tone = coverageTone(coverage);
  return (
    <span
      className={`dsh-tag ${tone}`}
      title={`${coverage.launched} de ${plural(coverage.expected, 'dia útil', 'dias úteis')} com ${what}`}
    >
      {coverageText(coverage)} dias · {COVERAGE_LABEL[tone]}
    </span>
  );
}

// ─── Histograma (3.2), regra 4 ──────────────────────────────────────────────────────────────────────────

export function HeadcountRows({
  rows,
  total,
  withTotal = true,
  scale,
}: {
  rows: readonly PortfolioRow[];
  total: PortfolioTotals['headcount'];
  withTotal?: boolean;
  /** O maior efetivo médio entre todas as obras, para os pedaços do PDF terem a mesma escala. */
  scale?: number;
}) {
  const list = rows.filter(row => row.headcount);
  if (!list.length) return <p className="dsh-empty">Nenhuma obra com lançamento no histograma.</p>;
  const peak = scale ?? Math.max(1, ...list.map(row => row.headcount!.dailyAverage));
  return (
    <>
      <div className="pf-rows">
        {list.map(row => {
          const h = row.headcount!;
          const contractor = h.dailyAverage * h.contractorShare;
          const own = h.dailyAverage - contractor;
          const width = (h.dailyAverage / peak) * 100;
          const top = h.companies
            .slice(0, 3)
            .map(company => `${company.name} ${decimal(company.averagePresent)}`)
            .join(' · ');
          return (
            <div
              key={row.work.id}
              className="pf-rowx"
              title={`${row.work.name}\nEfetivo médio ${int(h.dailyAverage)} por dia útil lançado (${int(own)} próprios e ${int(contractor)} de empreiteiros)\n${int(
                h.manDays,
              )} homens-dia · pico de ${int(h.peak)}${h.peakDay ? ` em ${dayMonth(h.peakDay)}` : ''}${top ? `\nMaiores equipes: ${top}` : ''}`}
            >
              <Name work={row.work} sub={h.lastDay ? `último dia ${dayMonth(h.lastDay)}` : undefined} />
              <span
                className="pf-stackb"
                role="img"
                aria-label={`Efetivo médio ${int(h.dailyAverage)}: ${int(own)} próprios e ${int(contractor)} de empreiteiros`}
                style={{ width: `${clamp(width)}%` }}
              >
                {own > 0 && <b style={{ flex: own, background: OWN }} />}
                {contractor > 0 && <b style={{ flex: contractor, background: CONTRACTOR }} />}
              </span>
              <span className="meta">
                <b>{int(h.dailyAverage)}</b> por dia · {pct(h.contractorShare * 100)} empreit. · <CoverageTag coverage={h.coverage} />
              </span>
              <span className="sub2">
                {int(h.manDays)} Hd · pico de {int(h.peak)}
                {h.peakDay ? ` em ${dayMonth(h.peakDay)}` : ''} · {plural(h.notes ?? 0, 'observação', 'observações')} ·{' '}
                {missingText(h.coverage)}
              </span>
            </div>
          );
        })}
        {withTotal && total.works > 1 && (
          <div className="pf-rowx total">
            <span className="nm">
              Todas<small>{plural(total.works, 'obra', 'obras')}</small>
            </span>
            <span className="muted">soma do efetivo médio das obras</span>
            <span className="meta">
              <b>{int(total.dailyAverage)}</b> por dia
              {total.contractorShare !== undefined && <> · {pct(total.contractorShare * 100)} empreit.</>} · {coverageText(total)} dias
            </span>
            <span className="sub2">
              {int(total.manDays)} Hd · {plural(total.notes, 'observação', 'observações')}
            </span>
          </div>
        )}
      </div>
      <Legend
        items={[
          { color: OWN, text: 'próprio (ATR/Takt)' },
          { color: CONTRACTOR, text: 'empreiteiros' },
        ]}
      />
    </>
  );
}

// ─── Produtividade (3.3), regra 5 ───────────────────────────────────────────────────────────────────────

export function ProductionRows({
  rows,
  total,
  withTotal = true,
}: {
  rows: readonly PortfolioRow[];
  total: PortfolioTotals['production'];
  withTotal?: boolean;
}) {
  const list = rows.filter(row => row.production);
  if (!list.length) return <p className="dsh-empty">Nenhuma obra com lançamento na produtividade.</p>;
  return (
    <>
      <div className="pf-rows">
        {list.map(row => {
          const p = row.production!;
          const share = p.measuredShare === undefined ? undefined : p.measuredShare * 100;
          return (
            <div
              key={row.work.id}
              className="pf-rowx"
              title={`${row.work.name}\n${plural(p.entries, 'lançamento', 'lançamentos')} no período · ${int(p.manDays)} homens-dia (${int(
                p.professionals ?? 0,
              )} de profissionais e ${int(p.helpers ?? 0)} de ajudantes)\n${int(p.measured)} com produção medida e ${int(p.pending)} a medir`}
            >
              <Name work={row.work} sub={p.lastDay ? `último dia ${dayMonth(p.lastDay)}` : undefined} />
              {p.entries ? (
                <span
                  className="pf-stackb"
                  role="img"
                  aria-label={`${int(p.measured)} lançamentos com produção medida e ${int(p.pending)} a medir`}
                >
                  {p.measured > 0 && <b style={{ flex: p.measured, background: MEASURED }} />}
                  {p.pending > 0 && <b style={{ flex: p.pending, background: PENDING }} />}
                </span>
              ) : (
                <span className="muted">nenhum lançamento no período</span>
              )}
              <span className="meta">
                <b>{share === undefined ? '—' : pct(share)}</b> medido · {int(p.entries)} lanç. · {int(p.manDays)} Hd ·{' '}
                <CoverageTag coverage={p.coverage} />
              </span>
              <span className="sub2">
                {plural(p.notes ?? 0, 'observação', 'observações')} · {missingText(p.coverage)}
              </span>
            </div>
          );
        })}
        {withTotal && total.works > 1 && (
          <div className="pf-rowx total">
            <span className="nm">
              Todas<small>{plural(total.works, 'obra', 'obras')}</small>
            </span>
            <span className="muted">parcela medida ponderada pelos lançamentos</span>
            <span className="meta">
              <b>{total.measuredShare === undefined ? '—' : pct(total.measuredShare * 100)}</b> medido · {int(total.entries)} lanç. ·{' '}
              {int(total.manDays)} Hd · {coverageText(total)} dias
            </span>
            <span className="sub2">{plural(total.notes, 'observação', 'observações')}</span>
          </div>
        )}
      </div>
      <Legend
        items={[
          { color: MEASURED, text: 'com produção medida' },
          { color: PENDING, text: 'a medir' },
        ]}
      />
    </>
  );
}

/** "Serviços medidos em mais de uma obra": produção por homem-dia de cada obra, lado a lado. Sem cor de bom ou
 * ruim: não há meta de produtividade por serviço; o negrito marca a melhor obra de cada linha. */
export function ServicesTable({ services }: { services: PortfolioServices }) {
  if (!services.rows.length)
    return <p className="dsh-empty">Nenhum serviço medido em mais de uma obra no período (mesmo nome e mesma unidade).</p>;
  return (
    <div className="pf-xscroll">
      <table className="pf-heat pf-svc">
        <thead>
          <tr>
            <th aria-label="Serviço" />
            {services.works.map(work => (
              <th key={work.id} scope="col" title={work.name}>
                {work.code || work.name}
              </th>
            ))}
            <th scope="col">Todas</th>
          </tr>
        </thead>
        <tbody>
          {services.rows.map(row => {
            const best = Math.max(...Object.values(row.byWork).map(cell => cell.perManDay));
            return (
              <tr key={`${row.key}|${row.unit}`}>
                <th scope="row" className="rowh" title={`${row.name} (${row.unit} por homem-dia)`}>
                  {row.name} <span className="t-mut">{row.unit}/Hd</span>
                </th>
                {services.works.map(work => {
                  const cell = row.byWork[work.id];
                  if (!cell)
                    return (
                      <td key={work.id} className="none" title={`${row.name} sem medição em ${work.name}`}>
                        ·
                      </td>
                    );
                  return (
                    <td
                      key={work.id}
                      className={cell.perManDay === best ? 'strong' : undefined}
                      title={`${row.name} em ${work.name}: ${decimal(cell.perManDay)} ${row.unit} por homem-dia\n${decimal(cell.quantity)} ${row.unit} em ${int(cell.manDays)} homens-dia`}
                    >
                      {decimal(cell.perManDay)}
                    </td>
                  );
                })}
                <td className="strong tot" title={`${row.name}, somando as obras: ${int(row.manDays)} homens-dia`}>
                  {decimal(row.perManDay)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
export const SERVICES_NOTE = `Até ${SERVICES_SHOWN} serviços, pelos homens-dia. O nome é digitado em cada obra: só pareia o que tem o mesmo nome (sem acento) e a mesma unidade.`;

// ─── Quadro de Restrições (1.4), regra 6 ────────────────────────────────────────────────────────────────

/** A linha "Por etiqueta" de cada obra e de "Todas" (01/12/2026): os abertos de cada etiqueta e, em vermelho, os
 * vencidos; "Sem etiqueta" em cinza. É a forma compacta da quebra, uma linha por obra, que cabe no PDF (a tabela
 * por etiqueta, com a coluna por obra, fica só na tela). Sem a quebra (bloco antigo), nada. */
function TagLine({ tags }: { tags: readonly RestrictionTagCount[] | undefined }) {
  if (!tags?.length) return null;
  return (
    <span className="sub2">
      Por etiqueta:{' '}
      {tags.map((item, index) => [
        index ? ' · ' : null,
        <span key={item.label} className={item.tag ? undefined : 'muted'} title={item.tag ? PENDING_TAG_NAMES[item.tag] : undefined}>
          {item.label} <b>{item.open}</b>
          {item.overdue ? <span className="t-bad"> ({item.overdue} venc.)</span> : null}
        </span>,
      ])}
    </span>
  );
}

/** `columns={2}` (01/12/2026) põe as obras em duas colunas: é o PDF do geral com muitas obras, em folha própria. */
export function RestrictionRows({
  rows,
  total,
  columns = 1,
}: {
  rows: readonly PortfolioRow[];
  total: PortfolioTotals['restrictions'];
  columns?: 1 | 2;
}) {
  const list = rows.filter(row => row.restrictions);
  if (!list.length) return <p className="dsh-empty">Nenhuma obra com cards no Quadro de Restrições.</p>;
  return (
    <>
      <div className="pf-rows" style={columns === 2 ? { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', columnGap: 24 } : undefined}>
        {list.map(row => {
          const r = row.restrictions!;
          const counts = `${r.byStatus.todo} a fazer · ${r.byStatus.doing} fazendo · ${r.byStatus.paused} pausados`;
          return (
            <div key={row.work.id} className="pf-rowx" title={`${row.work.name} em ${dayMonth(r.asOf)}\n${counts}`}>
              <Name work={row.work} sub={plural(r.open, 'card em aberto', 'cards em aberto')} />
              {r.open ? (
                <span className="pf-stackb" role="img" aria-label={`Cards em aberto: ${counts}`}>
                  {r.byStatus.todo > 0 && <b style={{ flex: r.byStatus.todo, background: TODO }} />}
                  {r.byStatus.doing > 0 && <b style={{ flex: r.byStatus.doing, background: DOING }} />}
                  {r.byStatus.paused > 0 && <b style={{ flex: r.byStatus.paused, background: PAUSED }} />}
                </span>
              ) : (
                <span className="muted">nenhum card em aberto</span>
              )}
              <span className="meta">
                <span className={r.overdue ? 't-bad' : 't-good'}>
                  <b>{r.overdue}</b> {r.overdue === 1 ? 'vencido' : 'vencidos'}
                </span>{' '}
                ·{' '}
                <span className={r.startOverdue ? 't-warn' : 't-good'}>
                  <b>{r.startOverdue}</b> começo atrasado
                </span>
              </span>
              <span className="sub2">
                No período: {plural(r.doneInPeriod, 'concluído', 'concluídos')}, {plural(r.createdInPeriod, 'criado', 'criados')}
                {r.cancelledInPeriod ? `, ${plural(r.cancelledInPeriod, 'cancelado', 'cancelados')}` : ''}
              </span>
              <TagLine tags={r.byTag} />
            </div>
          );
        })}
        {list.length > 1 && (
          <div className="pf-rowx total" style={columns === 2 ? { gridColumn: '1 / -1' } : undefined}>
            <span className="nm">
              Todas<small>{plural(total.open, 'card em aberto', 'cards em aberto')}</small>
            </span>
            <span className="muted">
              {plural(total.doneInPeriod, 'concluído', 'concluídos')} e {plural(total.createdInPeriod, 'criado', 'criados')} no período
            </span>
            <span className="meta">
              <span className={total.overdue ? 't-bad' : 't-good'}>
                <b>{total.overdue}</b> {total.overdue === 1 ? 'vencido' : 'vencidos'}
              </span>{' '}
              · <b>{total.startOverdue}</b> começo atrasado
            </span>
            <TagLine tags={total.byTag} />
          </div>
        )}
      </div>
      <Legend
        items={[
          { color: TODO, text: 'a fazer' },
          { color: DOING, text: 'fazendo' },
          { color: PAUSED, text: 'pausado' },
        ]}
      />
    </>
  );
}

/** Os cards em aberto por etiqueta somando as obras (01/12/2026): MAT, MO, SST e Método sempre, "Sem etiqueta" (os
 * cards anteriores à etiqueta obrigatória) quando houver; à direita, cada obra com vencidos / abertos. */
export function CardTagsList({ tags }: { tags: readonly PortfolioRestrictionTag[] }) {
  if (!tags.length) return <p className="dsh-empty">Nenhuma obra com cards no Quadro de Restrições.</p>;
  return (
    <div className="dsh-grid pf-g4">
      <div className="thd">
        <span>Etiqueta</span>
        <span className="num">Abertos</span>
        <span className="num">Vencidos</span>
        <span>Por obra (vencidos / abertos)</span>
      </div>
      {tags.map(row => (
        <div key={row.label}>
          <span
            className={`txt${row.tag ? '' : ' muted'}`}
            title={row.tag ? PENDING_TAG_NAMES[row.tag] : 'Cards criados antes de a etiqueta ser obrigatória'}
          >
            {row.label}
          </span>
          <span className="num">{row.open}</span>
          <span className={`num ${row.overdue ? 't-bad' : 't-good'}`}>{row.overdue}</span>
          <span
            className="muted txt"
            title={row.byWork.map(item => `${item.work.name}: ${item.overdue} vencidos de ${item.open} em aberto`).join('\n')}
          >
            {row.byWork.length
              ? row.byWork.map(item => `${item.work.code || item.work.name} ${item.overdue}/${item.open}`).join(' · ')
              : '—'}
          </span>
        </div>
      ))}
    </div>
  );
}

export function CardOwnersList({ owners }: { owners: PortfolioCardOwners }) {
  if (!owners.rows.length) return <p className="dsh-empty">Nenhum card vencido entre os responsáveis com mais cards em aberto.</p>;
  return (
    <div className="dsh-grid pf-g3">
      <div className="thd">
        <span>Responsável</span>
        <span className="num">Vencidos</span>
        <span>Por obra (vencidos / abertos)</span>
      </div>
      {owners.rows.map(row => (
        <div key={row.name}>
          <span className="txt" title={row.name}>
            {row.name}
          </span>
          <span className="num t-bad">{row.overdue}</span>
          <span
            className="muted txt"
            title={row.byWork.map(item => `${item.work.name}: ${item.overdue} vencidos de ${item.open} em aberto`).join('\n')}
          >
            {row.byWork.map(item => `${item.work.code || item.work.name} ${item.overdue}/${item.open}`).join(' · ')}
          </span>
        </div>
      ))}
    </div>
  );
}

// ─── Linha de Balanço e legalização (1.1), regra 7 ──────────────────────────────────────────────────────

/** Por obra, o real × planejado e o IDP na última medição fechada e, desde 02/12/2026, na linha de baixo, as durações
 * da linha de base e do planejamento ("Duração da linha de base 24,5 meses (“LB”) · planejamento 25,7 meses (+1,2
 * mês)"), também na obra ainda sem IDP. Uma linha só com a medição: na folha inteira do PDF ela não quebra; ao lado do
 * Quadro de Restrições quebra em duas, e `BALANCE_SIDE_MAX` (portfolio-print.tsx) conta com isso.
 *
 * 12/12/2026: a linha de baixo traz também o IDP sobre o previsto (real ÷ previsto pelo cronograma atual), logo depois
 * da medição, só o número; a dica traz a faixa e o real × previsto. Só texto, sem cor: a
 * etiqueta colorida e a ordem seguem o IDP da linha de base. Medido no Chromium em A4 (meia folha): com a linha de base
 * "Prevision — linha de base ativa (12/12/2026)" a linha de baixo continua em duas linhas (passa a três só com nome de
 * linha de base a partir de uns 55 caracteres), então `BALANCE_SIDE_MAX` segue valendo. */
export function IdpRows({ rows }: { rows: readonly PortfolioRow[] }) {
  const list = rows.filter(row => row.balance?.lob);
  if (!list.length) return <p className="dsh-empty">Nenhuma obra com Linha de Balanço.</p>;
  return (
    <>
      <div className="pf-rows">
        {list.map(row => {
          const lob = row.balance!.lob!;
          const weighting = lob.weighting === 'cost' ? 'peso por custo' : 'peso por duração';
          const spans = blockDurations(lob);
          const durations = lobDurationsText(spans);
          if (lob.idp === undefined || lob.real === undefined || lob.planned === undefined)
            return (
              <div key={row.work.id} className="pf-rowx">
                <Name work={row.work} sub={weighting} />
                <span className="muted">
                  {lob.status === 'no-baseline'
                    ? 'sem linha de base: sem IDP'
                    : lob.status === 'no-measurement'
                      ? 'sem medição fechada até o fim do período'
                      : 'nada planejado até a data da medição'}
                </span>
                <span />
                {durations && <span className="sub2">{durations}</span>}
              </div>
            );
          // A linha de baixo: a medição, a referência do IDP e as durações. Com a duração da linha de base, o nome dela já
          // vem na frase das durações e não se repete; sem ela, a referência e a duração do planejamento. Desde 22/12/2026
          // todo IDP tem linha de base (sem ela a obra cai no "sem linha de base" acima).
          const reference = !spans.baseline && lob.baselineName ? `linha de base ${lob.baselineName}` : '';
          const span = spans.baseline ? durations : spans.plan ? `Duração do planejamento ${formatMonths(spans.plan.months)}` : '';
          const second = idpCurrentView(lob);
          return (
            <div
              key={row.work.id}
              className="pf-rowx"
              title={`${row.work.name}\nReal ${pct(lob.real)} × planejado ${pct(lob.planned)}${
                lob.measurementDate ? ` na medição de ${formatDate(lob.measurementDate)}` : ''
              }\n${lob.baselineName ? `Linha de base: ${lob.baselineName} · ` : ''}${weighting}${
                second
                  ? `\n${IDP_CURRENT_LABEL} ${second.value} · ${second.label}: real ${pct(lob.real)} × previsto ${pct(second.current)} (${IDP_CURRENT_HINT})`
                  : ''
              }${durations ? `\n${durations}` : ''}`}
            >
              <Name work={row.work} sub={weighting} />
              <span className="pf-bullet" role="img" aria-label={`Real ${pct(lob.real)}, planejado ${pct(lob.planned)}`}>
                <span className="pl" style={{ width: `${clamp(lob.planned)}%` }} />
                <span className="me" style={{ width: `${clamp(lob.real)}%` }} />
              </span>
              <span className="meta">
                <b>{pct(lob.real)}</b> × {pct(lob.planned)} <span className={`dsh-tag ${idpToneOf(lob.idp)}`}>IDP {idpLabel(lob.idp)}</span>
              </span>
              <span className="sub2">
                {[
                  `${lob.measurementNumber !== undefined ? `Medição ${lob.measurementNumber}` : 'Última medição fechada'}${
                    lob.measurementDate ? ` de ${formatDate(lob.measurementDate)}` : ''
                  }`,
                  // Sem a faixa por extenso, que fica na dica: com ela, a linha com a linha de base do Prevision
                  // ("Prevision — linha de base ativa (12/12/2026)") quebrava em três na meia folha do PDF.
                  second ? `${IDP_CURRENT_LABEL} ${second.value}` : '',
                  reference,
                  span,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
          );
        })}
      </div>
      <Legend
        items={[
          { color: PLANNED, text: 'planejado' },
          { color: REAL, text: 'real' },
          // O segundo índice explicado só quando alguma obra o tem (12/12/2026).
          ...(list.some(row => idpCurrentView(row.balance!.lob!)) ? [{ text: `${IDP_CURRENT_LABEL}: ${IDP_CURRENT_HINT}` }] : []),
        ]}
      />
    </>
  );
}

/** Próximos marcos da Linha de Balanço por obra (16/12/2026, pedido da Giovanna, regra 20 do modelo): o nome da obra
 * com as contas ("6 marcos · 2 cumpridos · 1 atrasado") e, embaixo, até cinco marcos em aberto (`.dsh-marks`) e o
 * "e mais N", a mesma lista da aba 0. Só as obras com marco; sem nenhuma, uma linha avisa. `periodIn` acrescenta os
 * cumpridos no período. */
export function LobMilestoneRows({ rows, periodIn }: { rows: readonly PortfolioRow[]; periodIn?: string }) {
  const list = rows.filter(row => row.balance?.lob?.milestones);
  if (!list.length) return <p className="dsh-empty">Nenhuma obra com marco na Linha de Balanço.</p>;
  return (
    <div className="pf-rows">
      {list.map(row => {
        const summary = row.balance!.lob!.milestones!;
        return (
          <div key={row.work.id} className="pf-rowx">
            <Name work={row.work} sub={milestoneCountsText(summary)} />
            <div style={{ gridColumn: '2 / -1', minWidth: 0 }}>
              <LobNextMilestones summary={summary} periodIn={periodIn} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
export function LegalizationRows({ rows }: { rows: readonly PortfolioRow[] }) {
  const list = rows.filter(row => row.balance?.legalization);
  if (!list.length) return <p className="dsh-empty">Nenhuma obra com Gantt de legalização.</p>;
  return (
    <div className="pf-rows">
      {list.map(row => {
        const l = row.balance!.legalization!;
        const share = l.milestones.total ? (l.milestones.done / l.milestones.total) * 100 : 0;
        return (
          <div
            key={row.work.id}
            className="pf-rowx"
            title={`${row.work.name}\n${l.milestones.done} de ${plural(l.milestones.total, 'marco concluído', 'marcos concluídos')}\n${l.tasks.done} de ${plural(
              l.tasks.total,
              'tarefa concluída',
              'tarefas concluídas',
            )}`}
          >
            <Name work={row.work} sub={l.deliveryDate ? `entrega ${formatDate(l.deliveryDate)}` : undefined} />
            <span className="dsh-track" role="img" aria-label={`${l.milestones.done} de ${l.milestones.total} marcos concluídos`}>
              <b style={{ width: `${clamp(share)}%` }} />
            </span>
            <span className="meta">
              <b>
                {l.milestones.done}/{l.milestones.total}
              </b>{' '}
              marcos ·{' '}
              <span className={l.late ? 't-warn' : 't-good'}>
                <b>{l.late}</b> {l.late === 1 ? 'atrasada' : 'atrasadas'}
              </span>
            </span>
            <span className="sub2">
              {l.next ? `Próximo marco: ${l.next.name}, ${dayMonth(l.next.date)}` : 'Sem próximo marco'}
              {l.forecast && l.lateDays > 0 ? ` · entrega prevista ${formatDate(l.forecast)} (${l.lateDays} d.u. depois)` : ''}
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ─── Checklist de equipamentos (4.2), regra 8 ───────────────────────────────────────────────────────────

/** Na tela (09/12/2026, pedido da equipe de SST: "clicar no campo em vermelho direcionando para o preenchimento
 * pendente"), o vermelho de cada obra (a barra e "N vencidos") abre a aba 4.2 dela em "Checklists de hoje", e cada
 * checklist de "vencidos hoje" abre direto o preenchimento (`checklistFillPath`). No papel, só texto. */
export function ChecklistRows({
  rows,
  total,
  withTotal = true,
  variant = 'paper',
}: {
  rows: readonly PortfolioRow[];
  total: PortfolioTotals['checklist'];
  withTotal?: boolean;
  variant?: ChartVariant;
}) {
  const screen = variant === 'screen';
  const list = rows.filter(row => row.checklist);
  if (!list.length) return <p className="dsh-empty">Nenhuma obra com equipamento no checklist.</p>;
  return (
    <>
      <div className="pf-rows">
        {list.map(row => {
          const c = row.checklist!;
          const onTime = checklistOnTime(c);
          const late = `${c.pending} ${c.pending === 1 ? 'vencido' : 'vencidos'}`;
          const tabHref = workPath(row.work.id, 'checklist');
          const tabTitle = `Abrir a aba 4.2 de ${row.work.name} em Checklists de hoje`;
          const pending = c.pendingList.map(item => ({
            label: `${item.equipment} (${FREQUENCY_LABEL[item.frequency].toLowerCase()})`,
            href: checklistFillPath(row.work.id, item.equipmentId, item.modelId),
            title: `Preencher ${item.model} de ${item.equipment}`,
          }));
          const rest = c.pending - pending.length;
          const pendingText = pending.length
            ? ` · vencidos hoje: ${pending.map(item => item.label).join(', ')}${rest > 0 ? ` e mais ${rest}` : ''}`
            : '';
          return (
            <div
              key={row.work.id}
              className="pf-rowx"
              title={`${row.work.name}\nHoje: ${onTime} em dia e ${late} de ${plural(c.due, 'checklist devido', 'checklists devidos')}\nNo período: ${plural(
                c.runsInPeriod,
                'inspeção',
                'inspeções',
              )}, ${c.runsWithNonConformity} com não conformidade`}
            >
              <Name work={row.work} sub={plural(c.equipment, 'equipamento', 'equipamentos')} />
              {c.due ? (
                <span
                  className="pf-stackb"
                  role={screen ? undefined : 'img'}
                  aria-label={screen ? undefined : `Checklists de hoje: ${onTime} em dia e ${late}`}
                >
                  {onTime > 0 && <b style={{ flex: onTime, background: ON_TIME }} />}
                  {c.pending > 0 &&
                    (screen ? (
                      <Link
                        href={tabHref}
                        style={{ flex: c.pending, background: LATE }}
                        aria-label={`${late} hoje. ${tabTitle}`}
                        title={tabTitle}
                      />
                    ) : (
                      <b style={{ flex: c.pending, background: LATE }} />
                    ))}
                </span>
              ) : (
                <span className="muted">nenhum checklist devido hoje</span>
              )}
              <span className="meta">
                <b>
                  {onTime}/{c.due}
                </b>{' '}
                em dia ·{' '}
                {screen && c.pending > 0 ? (
                  <Link href={tabHref} className="t-bad pf-link" title={tabTitle}>
                    <b>{c.pending}</b> {c.pending === 1 ? 'vencido' : 'vencidos'}
                  </Link>
                ) : (
                  <span className={c.pending ? 't-bad' : 't-good'}>
                    <b>{c.pending}</b> {c.pending === 1 ? 'vencido' : 'vencidos'}
                  </span>
                )}{' '}
                ·{' '}
                <span className={c.nonConformities ? 't-warn' : 't-good'}>
                  <b>{c.nonConformities}</b> NC
                </span>
              </span>
              <span className="sub2">
                No período: {plural(c.runsInPeriod, 'inspeção', 'inspeções')}
                {c.runsWithNonConformity ? `, ${c.runsWithNonConformity} com não conformidade` : ''}
                {screen && pending.length > 0 ? (
                  <>
                    {' · vencidos hoje: '}
                    {pending.map((item, index) => (
                      <Fragment key={item.href}>
                        {index > 0 ? ', ' : ''}
                        <Link href={item.href} className="pf-link" title={item.title}>
                          {item.label}
                        </Link>
                      </Fragment>
                    ))}
                    {rest > 0 && (
                      <>
                        {' e '}
                        <Link href={tabHref} className="pf-link" title={tabTitle}>
                          mais {rest}
                        </Link>
                      </>
                    )}
                  </>
                ) : (
                  pendingText
                )}
              </span>
            </div>
          );
        })}
        {withTotal && total.works > 1 && (
          <div className="pf-rowx total">
            <span className="nm">
              Todas<small>{plural(total.equipment, 'equipamento', 'equipamentos')}</small>
            </span>
            <span className="muted">{plural(total.runsInPeriod, 'inspeção', 'inspeções')} no período</span>
            <span className="meta">
              <span className={total.pending ? 't-bad' : 't-good'}>
                <b>{total.pending}</b> {total.pending === 1 ? 'vencido' : 'vencidos'}
              </span>{' '}
              de {total.due} hoje · <b>{total.nonConformities}</b> NC
            </span>
          </div>
        )}
      </div>
      <Legend
        items={[
          { color: ON_TIME, text: 'em dia hoje' },
          { color: LATE, text: 'vencido hoje' },
          { text: 'NC = itens não conformes nas inspeções do período' },
          ...(screen && total.pending > 0
            ? [{ text: 'clique no vermelho para abrir a aba 4.2 da obra, e no checklist vencido para preenchê-lo' }]
            : []),
        ]}
      />
    </>
  );
}

// ─── Tabelas longas (01/12/2026) ────────────────────────────────────────────────────────────────────────

export interface ListColumn<T> {
  label: string;
  /** Coluna de texto (à esquerda); as demais são números, à direita. */
  text?: boolean;
  /** Explicação do título ao passar o mouse. */
  hint?: string;
  /** Largura no papel, em % da tabela (`table-layout: fixed`): é o que deixa a impressão estimar a altura. */
  width: number;
  /** O texto que pode quebrar linha no papel (só nas colunas de texto). */
  measure?: (item: T) => string;
  cell: (item: T) => ReactNode;
}

/** Largura média de um caractere no papel (Arial 9,5 px, misturando maiúsculas e números), com folga. */
const PAPER_CHAR = 5.6;
const PAPER_ROW = 18;
const PAPER_LINE = 12;
/** Altura de cada linha de uma tabela de lista no papel, num painel de `inner` px: uma linha a mais para cada quebra
 * do texto mais longo, pela largura fixa da coluna. A impressão (`portfolio-print.tsx`) usa isso para dividir as
 * tabelas em pedaços que cabem na folha. */
export function paperRowHeights<T>(columns: readonly ListColumn<T>[], items: readonly T[], inner: number): number[] {
  const measured = columns.filter(column => column.measure);
  return items.map(item => {
    const lines = Math.max(
      1,
      ...measured.map(column => {
        const perLine = Math.max(1, Math.floor(((column.width / 100) * inner - 8) / PAPER_CHAR));
        return Math.ceil(column.measure!(item).length / perLine);
      }),
    );
    return PAPER_ROW + PAPER_LINE * (lines - 1);
  });
}

/** Uma tabela de lista (sobre `pf-cmp`: a primeira coluna fica fixa ao rolar de lado no celular). Com `limit`, a
 * tela mostra as primeiras linhas e o botão "Ver todas (N)", que alterna com "Ver menos"; sem `limit`, todas as
 * linhas recebidas. `paper` fixa a largura das colunas (o PDF divide a tabela pela altura estimada das linhas). */
export function ListTable<T>({
  caption,
  columns,
  items,
  rowKey,
  limit,
  paper = false,
}: {
  caption: string;
  columns: ListColumn<T>[];
  items: readonly T[];
  rowKey: (item: T) => string;
  limit?: number;
  paper?: boolean;
}) {
  const [all, setAll] = useState(false);
  const cut = limit !== undefined && items.length > limit;
  const shown = cut && !all ? items.slice(0, limit) : items;
  return (
    <>
      <div className="pf-xscroll">
        <table className={`pf-cmp pf-list${paper ? ' pf-fixed' : ''}`}>
          <caption className="sr-only">{caption}</caption>
          {paper && (
            <colgroup>
              {columns.map(column => (
                <col key={column.label} style={{ width: `${column.width}%` }} />
              ))}
            </colgroup>
          )}
          <thead>
            <tr>
              {columns.map(column => (
                <th key={column.label} scope="col" className={column.text ? 'l' : undefined} title={column.hint}>
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map(item => (
              <tr key={rowKey(item)}>
                {columns.map(column => (
                  <td key={column.label} className={column.text ? 'l' : undefined}>
                    {column.cell(item)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {cut && (
        <button type="button" className="pf-more" aria-expanded={all} onClick={() => setAll(open => !open)}>
          {all ? 'Ver menos' : `Ver todas (${items.length})`}
        </button>
      )}
    </>
  );
}

const codeOf = (work: PortfolioWork) => work.code || work.name;
/** "HRZ · MRT", com o detalhe de cada obra ao passar o mouse. */
function WorksCell({ works, detail }: { works: readonly PortfolioWork[]; detail: string }) {
  return (
    <span className="t-mut" title={detail}>
      {works.map(codeOf).join(' · ')}
    </span>
  );
}

// ─── Histograma (3.2): série, empresas e funções ────────────────────────────────────────────────────────

/** "Efetivo ao longo do período": uma coluna por semana (ou mês), empilhada por obra, com o total em cima. A cor
 * de cada obra é a da série categórica, sempre com a legenda e a dica (obra e valor) ao lado. */
export function CrewSeriesChart({ series, variant }: { series: PortfolioCrewSeries; variant: ChartVariant }) {
  if (!series.points.length || !series.works.length) return <p className="dsh-empty">Nenhum efetivo lançado no período.</p>;
  const paper = variant === 'paper';
  const W = paper ? 360 : 640;
  const H = paper ? 190 : 220;
  const TOP = 16;
  const BOTTOM = 20;
  const SIDE = 6;
  const plot = H - TOP - BOTTOM;
  const n = series.points.length;
  const step = (W - SIDE * 2) / n;
  const bar = Math.min(34, step * 0.64);
  const max = Math.max(1, ...series.points.map(point => point.total));
  const every = Math.max(1, Math.ceil(n / (paper ? 9 : 16)));
  const font = step < 30 ? 8.5 : 10;
  const grain = series.grain === 'semana' ? 'semana' : 'mês';
  return (
    <>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Efetivo médio por dia útil, por ${grain}, somando as obras: ${series.points
          .map(point => `${point.label} ${int(point.total)}`)
          .join('; ')}`}
      >
        <line x1={SIDE} x2={W - SIDE} y1={TOP + plot} y2={TOP + plot} stroke="#c4d3df" />
        {series.points.map((point, index) => {
          const x = SIDE + step * index + (step - bar) / 2;
          let y = TOP + plot;
          return (
            <g key={point.key}>
              {series.works.map((work, at) => {
                const value = point.byWork[work.id] ?? 0;
                if (value <= 0) return null;
                const height = (value / max) * plot;
                y -= height;
                return (
                  <rect key={work.id} x={x} y={y} width={bar} height={Math.max(0.5, height - 0.5)} fill={seriesColor(at)}>
                    <title>{`${work.name}, ${point.label}: ${int(value)} por dia útil`}</title>
                  </rect>
                );
              })}
              <text
                x={x + bar / 2}
                y={TOP + plot - (point.total / max) * plot - 3}
                textAnchor="middle"
                fontSize={font}
                fontWeight={700}
                fill="#1b3348"
              >
                {int(point.total)}
              </text>
              {index % every === 0 && (
                <text x={x + bar / 2} y={H - 6} textAnchor="middle" fontSize={font} fill="#59738a">
                  {point.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <Legend items={series.works.map((work, at) => ({ color: seriesColor(at), text: codeOf(work) }))} />
    </>
  );
}

const worksCodes = (works: readonly PortfolioWork[]) => works.map(codeOf).join(' · ');
type CrewRow = PortfolioCrewRank['rows'][number];

/** As colunas de empresas ou funções somando as obras (tela, papel e a estimativa de altura da impressão). */
export function crewRankColumns(kind: 'empresa' | 'funcao'): ListColumn<CrewRow>[] {
  const company = kind === 'empresa';
  return [
    {
      label: company ? 'Empresa' : 'Função',
      text: true,
      width: company ? 30 : 36,
      measure: row => row.name,
      cell: row => <span title={row.name}>{row.name}</span>,
    },
    ...(company
      ? [
          {
            label: 'Vínculo',
            text: true,
            width: 11,
            cell: (row: CrewRow) => (row.own ? 'Próprio' : 'Empreiteiro'),
          } satisfies ListColumn<CrewRow>,
        ]
      : []),
    {
      label: 'Obras',
      text: true,
      width: 29,
      measure: row => worksCodes(row.byWork.map(cell => cell.work)),
      cell: row => (
        <WorksCell
          works={row.byWork.map(cell => cell.work)}
          detail={row.byWork
            .map(
              cell =>
                `${cell.work.name}: ${int(cell.manDays)} Hd em ${plural(cell.daysPresent, 'dia', 'dias')}, média de ${decimal(
                  cell.averagePresent,
                )}, pico de ${int(cell.peak)}`,
            )
            .join('\n')}
        />
      ),
    },
    { label: 'Hd', width: 9, hint: 'Homens-dia no período, somando as obras', cell: row => <b>{int(row.manDays)}</b> },
    {
      label: 'Média/dia',
      width: 10,
      hint: 'Soma, entre as obras, da média de pessoas nos dias em que esteve na obra',
      cell: row => decimal(row.averagePresent),
    },
    {
      label: 'Maior pico',
      width: company ? 11 : 16,
      hint: 'O maior efetivo num dia, numa obra só',
      cell: row => (
        <span title={`Em ${row.peakWork.name}`}>
          {int(row.peak)} <span className="t-mut">{codeOf(row.peakWork)}</span>
        </span>
      ),
    },
  ];
}

/** Empresas ou funções somando as obras: Hd, média por dia (soma das médias de cada obra nos dias em que esteve)
 * e o maior pico numa obra. Nas empresas, próprio (ATR/Takt) × empreiteiro. */
export function CrewRankTable({
  kind,
  rows,
  limit,
  paper,
}: {
  kind: 'empresa' | 'funcao';
  rows: PortfolioCrewRank['rows'];
  limit?: number;
  paper?: boolean;
}) {
  if (!rows.length) return <p className="dsh-empty">{kind === 'empresa' ? 'Nenhuma empresa no período.' : 'Nenhuma função no período.'}</p>;
  return (
    <ListTable
      caption={kind === 'empresa' ? 'Empresas do histograma, somando as obras' : 'Funções do histograma, somando as obras'}
      columns={crewRankColumns(kind)}
      items={rows}
      rowKey={row => row.key}
      limit={limit}
      paper={paper}
    />
  );
}

// ─── Produtividade (3.3): profissionais × ajudantes e as listas ─────────────────────────────────────────

const PROFESSIONAL = '#1c5cab';
const HELPER = '#8cc6e4';

/** Homens-dia de profissionais × ajudantes por obra, na mesma escala entre as obras. */
export function CrewMixRows({
  rows,
  total,
  withTotal = true,
  scale,
}: {
  rows: readonly PortfolioRow[];
  total: PortfolioTotals['production'];
  withTotal?: boolean;
  scale?: number;
}) {
  const list = rows.filter(row => row.production);
  if (!list.length) return <p className="dsh-empty">Nenhuma obra com lançamento na produtividade.</p>;
  const peak = scale ?? Math.max(1, ...list.map(row => row.production!.manDays));
  return (
    <>
      <div className="pf-rows">
        {list.map(row => {
          const p = row.production!;
          const pro = p.professionals ?? 0;
          const help = p.helpers ?? 0;
          return (
            <div
              key={row.work.id}
              className="pf-rowx"
              title={`${row.work.name}\n${int(pro)} Hd de profissionais e ${int(help)} Hd de ajudantes`}
            >
              <Name work={row.work} />
              {pro + help > 0 ? (
                <span
                  className="pf-stackb"
                  role="img"
                  aria-label={`${int(pro)} homens-dia de profissionais e ${int(help)} de ajudantes`}
                  style={{ width: `${clamp(((pro + help) / peak) * 100)}%` }}
                >
                  {pro > 0 && <b style={{ flex: pro, background: PROFESSIONAL }} />}
                  {help > 0 && <b style={{ flex: help, background: HELPER }} />}
                </span>
              ) : (
                <span className="muted">nenhum homem-dia</span>
              )}
              <span className="meta">
                <b>{int(pro)}</b> prof. · {int(help)} ajud.
              </span>
            </div>
          );
        })}
        {withTotal && total.works > 1 && (
          <div className="pf-rowx total">
            <span className="nm">Todas</span>
            <span className="muted">{int(total.manDays)} Hd somando as obras</span>
            <span className="meta">
              <b>{int(total.professionals)}</b> prof. · {int(total.helpers)} ajud.
            </span>
          </div>
        )}
      </div>
      <Legend
        items={[
          { color: PROFESSIONAL, text: 'profissionais (Hd)' },
          { color: HELPER, text: 'ajudantes (Hd)' },
        ]}
      />
    </>
  );
}

type ServiceRow = PortfolioServiceList['rows'][number];
export const serviceListColumns: ListColumn<ServiceRow>[] = [
  { label: 'Serviço', text: true, width: 31, measure: row => row.name, cell: row => <span title={row.name}>{row.name}</span> },
  { label: 'Unidade', text: true, width: 8, cell: row => row.unit },
  { label: 'Obra', text: true, width: 8, cell: row => <span title={row.work.name}>{codeOf(row.work)}</span> },
  { label: 'Quantidade', width: 10, cell: row => decimal(row.quantity) },
  { label: 'Hd', width: 7, cell: row => int(row.manDays) },
  { label: 'Produção/Hd', width: 10, hint: 'Quantidade ÷ homens-dia no período', cell: row => <b>{decimal(row.perManDay)}</b> },
  { label: 'Melhor', width: 8, hint: 'A maior produção por homem-dia num lançamento', cell: row => decimal(row.best) },
  { label: 'Pior', width: 8, hint: 'A menor produção por homem-dia num lançamento', cell: row => decimal(row.worst) },
  { label: 'Medidos', width: 10, hint: 'Lançamentos com produção medida', cell: row => int(row.measured) },
];

/** "Serviços medidos": todos os serviços de todas as obras, em ordem de serviço e obra. Melhor e pior = a maior e
 * a menor produção por homem-dia num lançamento. Sem cor de bom ou ruim (não há meta por serviço). */
export function ServiceListTable({ rows, limit, paper }: { rows: PortfolioServiceList['rows']; limit?: number; paper?: boolean }) {
  if (!rows.length) return <p className="dsh-empty">Nenhum serviço com produção medida no período.</p>;
  return (
    <ListTable
      caption="Serviços medidos em todas as obras"
      columns={serviceListColumns}
      items={rows}
      rowKey={row => `${row.key}|${row.unit}|${row.work.id}`}
      limit={limit}
      paper={paper}
    />
  );
}

type ContractorRow = PortfolioContractors['rows'][number];
export const contractorColumns: ListColumn<ContractorRow>[] = [
  {
    label: 'Empreiteiro',
    text: true,
    width: 32,
    measure: row => row.name || 'sem empreiteiro informado',
    cell: row => (row.name ? <span title={row.name}>{row.name}</span> : <span className="t-mut">sem empreiteiro informado</span>),
  },
  {
    label: 'Obras',
    text: true,
    width: 28,
    measure: row => worksCodes(row.byWork.map(cell => cell.work)),
    cell: row => (
      <WorksCell
        works={row.byWork.map(cell => cell.work)}
        detail={row.byWork
          .map(
            cell =>
              `${cell.work.name}: ${plural(cell.entries, 'lançamento', 'lançamentos')} (${int(cell.measured)} medidos), ${int(
                cell.manDays,
              )} Hd, ${plural(cell.services, 'serviço', 'serviços')}`,
          )
          .join('\n')}
      />
    ),
  },
  { label: 'Lançamentos', width: 11, cell: row => int(row.entries) },
  { label: 'Medidos', width: 10, cell: row => int(row.measured) },
  { label: 'Hd', width: 9, cell: row => <b>{int(row.manDays)}</b> },
  { label: 'Serviços', width: 10, hint: 'Soma dos serviços distintos de cada obra', cell: row => int(row.services) },
];

export function ContractorsTable({ rows, limit, paper }: { rows: PortfolioContractors['rows']; limit?: number; paper?: boolean }) {
  if (!rows.length) return <p className="dsh-empty">Nenhum empreiteiro com lançamento no período.</p>;
  return (
    <ListTable
      caption="Empreiteiros da produtividade, somando as obras"
      columns={contractorColumns}
      items={rows}
      rowKey={row => row.key}
      limit={limit}
      paper={paper}
    />
  );
}

type UnmeasuredRow = PortfolioUnmeasured['rows'][number];
export const unmeasuredColumns: ListColumn<UnmeasuredRow>[] = [
  { label: 'Serviço', text: true, width: 52, measure: row => row.name, cell: row => <span title={row.name}>{row.name}</span> },
  { label: 'Obra', text: true, width: 14, cell: row => <span title={row.work.name}>{codeOf(row.work)}</span> },
  { label: 'Lançamentos', width: 20, cell: row => int(row.entries) },
  { label: 'Hd', width: 14, cell: row => <b>{int(row.manDays)}</b> },
];

export function UnmeasuredTable({ rows, limit, paper }: { rows: PortfolioUnmeasured['rows']; limit?: number; paper?: boolean }) {
  if (!rows.length) return <p className="dsh-empty">Nenhum serviço a medir no período.</p>;
  return (
    <ListTable
      caption="Serviços a medir"
      columns={unmeasuredColumns}
      items={rows}
      rowKey={row => `${row.key}|${row.work.id}`}
      limit={limit}
      paper={paper}
    />
  );
}

// ─── Diário de Obra (3.4) ───────────────────────────────────────────────────────────────────────────────

const SENT = '#2a78d6';
const DRAFT = '#cde2fb';
const REFUSED = '#be123c';
export const WEATHER_COLORS: Record<DailyWeather, string> = {
  fine: '#f5c542',
  light_rain: '#8cc6e4',
  heavy_rain: '#1c5cab',
  unworkable: '#be123c',
};
export const EQUIPMENT_COLORS: Record<DailyEquipmentStatus, string> = { in_use: '#2a78d6', idle: '#cde2fb', out_of_order: '#be123c' };
const mm = (value: number) => `${decimal(value)} mm`;
const refusedText = (failed: number) => (failed ? ` (${int(failed)} ${failed === 1 ? 'recusado' : 'recusados'} pelo Sienge)` : '');

/** Diários por obra: enviados × rascunhos (os recusados pelo Sienge em vermelho), os dias úteis com diário sobre
 * os esperados (faixas do histograma), os dias que faltaram, o último diário e o último enviado. */
export function DailyRows({
  rows,
  total,
  withTotal = true,
}: {
  rows: readonly PortfolioRow[];
  total: PortfolioTotals['daily'];
  withTotal?: boolean;
}) {
  const list = rows.filter(row => row.daily);
  if (!list.length) return <p className="dsh-empty">Nenhuma obra com Diário de Obra.</p>;
  return (
    <>
      <div className="pf-rows">
        {list.map(row => {
          const d = row.daily!;
          const drafts = Math.max(0, d.drafts - d.failed);
          return (
            <div
              key={row.work.id}
              className="pf-rowx"
              title={`${row.work.name}\n${plural(d.reports, 'diário', 'diários')} no período: ${int(d.sent)} enviados ao Sienge e ${int(
                d.drafts,
              )} rascunhos${refusedText(d.failed)}`}
            >
              <Name work={row.work} sub={d.lastDay ? `último diário ${dayMonth(d.lastDay)}` : 'nenhum diário até o fim do período'} />
              {d.reports ? (
                <span
                  className="pf-stackb"
                  role="img"
                  aria-label={`${int(d.sent)} diários enviados ao Sienge, ${int(drafts)} rascunhos e ${int(d.failed)} recusados pelo Sienge`}
                >
                  {d.sent > 0 && <b style={{ flex: d.sent, background: SENT }} />}
                  {drafts > 0 && <b style={{ flex: drafts, background: DRAFT }} />}
                  {d.failed > 0 && <b style={{ flex: d.failed, background: REFUSED }} />}
                </span>
              ) : (
                <span className="muted">nenhum diário no período</span>
              )}
              <span className="meta">
                <b>{int(d.reports)}</b> {d.reports === 1 ? 'diário' : 'diários'} · <CoverageTag coverage={d.coverage} what="diário" />
              </span>
              <span className="sub2">
                {int(d.sent)} {d.sent === 1 ? 'enviado' : 'enviados'}, {int(d.drafts)} {d.drafts === 1 ? 'rascunho' : 'rascunhos'}
                {refusedText(d.failed)} · {d.lastSentDay ? `último enviado ${dayMonth(d.lastSentDay)}` : 'nenhum enviado'} ·{' '}
                {missingText(d.coverage).replace('lançamento', 'diário')}
                {dailyWithoutResponsible(d.responsibles) && (
                  <>
                    {' '}
                    · <span className="t-warn">{DAILY_NO_RESPONSIBLE}</span>
                  </>
                )}
              </span>
            </div>
          );
        })}
        {withTotal && total.works > 1 && (
          <div className="pf-rowx total">
            <span className="nm">
              Todas<small>{plural(total.works, 'obra', 'obras')}</small>
            </span>
            <span className="muted">
              {int(total.sent)} enviados, {int(total.drafts)} rascunhos{refusedText(total.failed)}
            </span>
            <span className="meta">
              <b>{int(total.reports)}</b> {total.reports === 1 ? 'diário' : 'diários'} · {coverageText(total)} dias
            </span>
          </div>
        )}
      </div>
      <Legend
        items={[
          { color: SENT, text: 'enviado ao Sienge' },
          { color: DRAFT, text: 'rascunho' },
          { color: REFUSED, text: 'recusado pelo Sienge' },
        ]}
      />
    </>
  );
}

/** Clima dos diários por obra (o pior turno do dia) e a chuva acumulada. */
export function WeatherRows({
  rows,
  total,
  withTotal = true,
}: {
  rows: readonly PortfolioRow[];
  total: PortfolioTotals['daily'];
  withTotal?: boolean;
}) {
  const list = rows.filter(row => row.daily);
  if (!list.length) return <p className="dsh-empty">Nenhuma obra com Diário de Obra.</p>;
  const counts = (weather: Record<DailyWeather, number>) =>
    DAILY_WEATHER_KEYS.map(key => `${int(weather[key] ?? 0)} ${DAILY_WEATHER_LABEL[key].toLowerCase()}`).join(', ');
  const bar = (weather: Record<DailyWeather, number>) => {
    const filled = DAILY_WEATHER_KEYS.filter(key => (weather[key] ?? 0) > 0);
    if (!filled.length) return <span className="muted">nenhum diário com turno</span>;
    return (
      <span className="pf-stackb" role="img" aria-label={`Clima dos diários: ${counts(weather)}`}>
        {filled.map(key => (
          <b key={key} style={{ flex: weather[key], background: WEATHER_COLORS[key] }} />
        ))}
      </span>
    );
  };
  return (
    <>
      <div className="pf-rows">
        {list.map(row => {
          const d = row.daily!;
          return (
            <div key={row.work.id} className="pf-rowx" title={`${row.work.name}\nDiários por clima: ${counts(d.weather)}`}>
              <Name work={row.work} />
              {bar(d.weather)}
              <span className="meta" title={`Índice pluviométrico informado em ${plural(d.rainfallDays, 'diário', 'diários')}`}>
                <b>{mm(d.rainfall)}</b> em {plural(d.rainfallDays, 'diário', 'diários')}
              </span>
            </div>
          );
        })}
        {withTotal && total.works > 1 && (
          <div className="pf-rowx total" title={`Diários por clima, somando as obras: ${counts(total.weather)}`}>
            <span className="nm">Todas</span>
            {bar(total.weather)}
            <span className="meta">
              <b>{mm(total.rainfall)}</b> em {plural(total.rainfallDays, 'diário', 'diários')}
            </span>
          </div>
        )}
      </div>
      <Legend items={DAILY_WEATHER_KEYS.map(key => ({ color: WEATHER_COLORS[key], text: DAILY_WEATHER_LABEL[key] }))} />
    </>
  );
}

/** A célula "Responsáveis" (20/12/2026, regra 10): os nomes de quem recebe o lembrete; na obra ligada ao Sienge sem
 * ninguém, "sem responsável" em âmbar; na obra sem ligação, "sem lembrete"; sem a informação (banco sem a 0082 ou
 * falha na leitura), "—". Embaixo, quantos estão marcados e não recebem. */
function ResponsiblesCell({ responsibles }: { responsibles: DailyResponsiblesBlock | undefined }) {
  if (!responsibles)
    return (
      <td className="rs t-mut" title="Não foi possível saber quem é responsável pelo diário">
        —
      </td>
    );
  const { names, blocked, siengeLinked } = responsibles;
  const title = `Responsáveis pelo Diário de Obra: ${dailyResponsiblesText(responsibles)}`;
  const note = [
    blocked ? plural(blocked, 'marcado não recebe', 'marcados não recebem') : '',
    names.length && siengeLinked === false ? 'sem lembrete: sem ligação com o Sienge' : '',
  ].filter(Boolean);
  return (
    <td className="rs" title={title}>
      {names.length ? (
        names.join(', ')
      ) : siengeLinked === true ? (
        <span className="t-warn">{DAILY_NO_RESPONSIBLE}</span>
      ) : siengeLinked === false ? (
        <span className="t-mut">sem lembrete</span>
      ) : (
        <span className="t-mut">nenhum</span>
      )}
      {note.length > 0 && <span className="s t-mut">{note.join(' · ')}</span>}
    </td>
  );
}

/** O texto da célula "Responsáveis" do papel, para estimar a altura da linha (`portfolio-print.tsx`). */
export const responsiblesCellText = (responsibles: DailyResponsiblesBlock | undefined) =>
  responsibles ? dailyResponsiblesText(responsibles) : '—';

/** O Diário de Obra por obra numa tabela, com todos os números do bloco, e a linha "Todas" somando as obras. Desde
 * 20/12/2026, a coluna "Responsáveis" (quem recebe o lembrete), só quando alguma obra traz a informação. */
export function DailyWorksTable({
  rows,
  total,
  withTotal = true,
}: {
  rows: readonly PortfolioRow[];
  total: PortfolioTotals['daily'];
  withTotal?: boolean;
}) {
  const list = rows.filter(row => row.daily);
  if (!list.length) return <p className="dsh-empty">Nenhuma obra com Diário de Obra.</p>;
  const withResponsibles = total.responsibles.known > 0;
  const missingResponsible = total.responsibles.without.length;
  type Cells = Pick<
    PortfolioTotals['daily'],
    'sent' | 'drafts' | 'failed' | 'shifts' | 'tasks' | 'tasksFromPlan' | 'events' | 'equipment' | 'photos' | 'photosPending' | 'rainfall'
  >;
  const cells = (d: Cells) => (
    <>
      <td>{int(d.sent)}</td>
      <td>{int(d.drafts)}</td>
      <td className={d.failed ? 't-bad' : undefined}>{int(d.failed)}</td>
      {DAILY_SHIFT_KEYS.map((key, at) => (
        <td key={key} className={at === 0 ? 'sep' : undefined}>
          {int(d.shifts[key] ?? 0)}
        </td>
      ))}
      <td className="sep">
        {int(d.tasks)}
        <span className="s t-mut">{int(d.tasksFromPlan)} do curto prazo</span>
      </td>
      <td>{int(d.events)}</td>
      {DAILY_EQUIPMENT_STATUS.map((key, at) => (
        <td
          key={key}
          className={`${at === 0 ? 'sep' : ''}${key === 'out_of_order' && d.equipment[key] ? ' t-bad' : ''}`.trim() || undefined}
        >
          {int(d.equipment[key] ?? 0)}
        </td>
      ))}
      <td className="sep">
        {int(d.photos)}
        <span className={`s ${d.photosPending ? 't-warn' : 't-mut'}`}>{int(d.photosPending)} pendentes</span>
      </td>
      <td>{mm(d.rainfall)}</td>
    </>
  );
  return (
    <div className="pf-xscroll">
      <table className="pf-cmp pf-sstt pf-diary">
        <caption className="sr-only">Diário de Obra por obra no período</caption>
        <thead>
          <tr>
            <th scope="col">Obra</th>
            {withResponsibles && (
              <th scope="col" className="rs" title={`Quem recebe o ${DAILY_REMINDER_TIMES}, marcado em Configurações da obra`}>
                <span className="grp">Lembrete</span>Responsáveis
              </th>
            )}
            <th scope="col" title="Dias úteis com diário (enviado ou rascunho) sobre os esperados">
              <span className="grp">Diários</span>Dias com diário
            </th>
            <th scope="col">
              <span className="grp">&nbsp;</span>Enviados
            </th>
            <th scope="col">
              <span className="grp">&nbsp;</span>Rascunhos
            </th>
            <th scope="col" title="Rascunhos cuja última tentativa de envio o Sienge recusou">
              <span className="grp">&nbsp;</span>Recusados
            </th>
            {DAILY_SHIFT_KEYS.map((key, at) => (
              <th key={key} scope="col" className={at === 0 ? 'sep' : undefined}>
                <span className="grp">{at === 0 ? 'Turnos' : ' '}</span>
                {DAILY_SHIFT_LABEL[key]}
              </th>
            ))}
            <th scope="col" className="sep" title="Atividades lançadas nos diários; quantas vieram do curto prazo">
              <span className="grp">Lançado</span>Atividades
            </th>
            <th scope="col">
              <span className="grp">&nbsp;</span>Ocorrências
            </th>
            {DAILY_EQUIPMENT_STATUS.map((key, at) => (
              <th key={key} scope="col" className={at === 0 ? 'sep' : undefined} title="Quantidade × dias">
                <span className="grp">{at === 0 ? 'Equipamentos' : ' '}</span>
                {DAILY_EQUIPMENT_STATUS_LABEL[key]}
              </th>
            ))}
            <th scope="col" className="sep" title="Fotos dos diários; pendentes = ainda não foram ao Sienge">
              <span className="grp">&nbsp;</span>Fotos
            </th>
            <th scope="col" title="Índice pluviométrico somado">
              <span className="grp">&nbsp;</span>Chuva
            </th>
          </tr>
        </thead>
        <tbody>
          {list.map(row => {
            const d = row.daily!;
            return (
              <tr key={row.work.id}>
                <td className="ob">
                  <b>{row.work.name}</b>
                  <small>
                    {[
                      row.work.code,
                      d.lastDay ? `último ${dayMonth(d.lastDay)}` : '',
                      d.lastSentDay ? `enviado ${dayMonth(d.lastSentDay)}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </td>
                {withResponsibles && <ResponsiblesCell responsibles={d.responsibles} />}
                <td>
                  <CoverageTag coverage={d.coverage} what="diário" />
                </td>
                {cells(d)}
              </tr>
            );
          })}
          {withTotal && total.works > 1 && (
            <tr className="total">
              <td className="ob">
                <b>Todas as obras</b>
              </td>
              {withResponsibles && (
                <td className="rs">
                  {missingResponsible ? (
                    <span className="t-warn">{plural(missingResponsible, 'obra sem responsável', 'obras sem responsável')}</span>
                  ) : (
                    <span className="t-mut">nenhuma obra sem responsável</span>
                  )}
                </td>
              )}
              <td>{coverageText(total)}</td>
              {cells(total)}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

type EventRow = PortfolioDailyEvents['rows'][number];
const eventsByWork = (row: EventRow) => row.byWork.map(cell => `${codeOf(cell.work)} ${int(cell.count)}`).join(' · ');
export const dailyEventColumns: ListColumn<EventRow>[] = [
  {
    label: 'Tipo de ocorrência',
    text: true,
    width: 46,
    measure: row => row.label,
    cell: row => <span title={row.label}>{row.label}</span>,
  },
  { label: 'Total', width: 14, cell: row => <b>{int(row.total)}</b> },
  {
    label: 'Por obra',
    text: true,
    width: 40,
    measure: eventsByWork,
    cell: row => (
      <span className="t-mut" title={row.byWork.map(cell => `${cell.work.name}: ${int(cell.count)}`).join('\n')}>
        {eventsByWork(row)}
      </span>
    ),
  },
];

export function DailyEventsTable({ rows, limit, paper }: { rows: PortfolioDailyEvents['rows']; limit?: number; paper?: boolean }) {
  if (!rows.length) return <p className="dsh-empty">Nenhuma ocorrência nos diários do período.</p>;
  return (
    <ListTable
      caption="Ocorrências dos diários por tipo, somando as obras"
      columns={dailyEventColumns}
      items={rows}
      rowKey={row => row.key}
      limit={limit}
      paper={paper}
    />
  );
}

/** Equipamentos por situação (somando as obras), em uma barra com legenda. */
export function DailyEquipmentStatusBar({ total }: { total: PortfolioTotals['daily'] }) {
  const filled = DAILY_EQUIPMENT_STATUS.filter(key => (total.equipment[key] ?? 0) > 0);
  if (!filled.length) return <p className="dsh-empty">Nenhum equipamento nos diários do período.</p>;
  const text = DAILY_EQUIPMENT_STATUS.map(key => `${DAILY_EQUIPMENT_STATUS_LABEL[key]} ${int(total.equipment[key] ?? 0)}`).join(' · ');
  return (
    <div className="pf-eqs">
      <span className="pf-stackb" role="img" aria-label={`Equipamentos por situação, quantidade × dias: ${text}`}>
        {filled.map(key => (
          <b key={key} style={{ flex: total.equipment[key], background: EQUIPMENT_COLORS[key] }} />
        ))}
      </span>
      <Legend
        items={DAILY_EQUIPMENT_STATUS.map(key => ({
          color: EQUIPMENT_COLORS[key],
          text: `${DAILY_EQUIPMENT_STATUS_LABEL[key].toLowerCase()} ${int(total.equipment[key] ?? 0)}`,
        }))}
      />
    </div>
  );
}

type EquipmentRow = PortfolioDailyEquipment['rows'][number];
const equipmentByWork = (row: EquipmentRow) => row.byWork.map(cell => `${codeOf(cell.work)} ${int(cell.quantity)}`).join(' · ');
export const dailyEquipmentColumns: ListColumn<EquipmentRow>[] = [
  { label: 'Equipamento', text: true, width: 38, measure: row => row.label, cell: row => <span title={row.label}>{row.label}</span> },
  { label: 'Qtd. × dias', width: 15, hint: 'Quantidade × dias nos diários do período', cell: row => <b>{int(row.quantity)}</b> },
  { label: 'Quebrados', width: 14, cell: row => <span className={row.outOfOrder ? 't-bad' : undefined}>{int(row.outOfOrder)}</span> },
  {
    label: 'Por obra',
    text: true,
    width: 33,
    measure: equipmentByWork,
    cell: row => (
      <span
        className="t-mut"
        title={row.byWork.map(cell => `${cell.work.name}: ${int(cell.quantity)} (${int(cell.outOfOrder)} quebrados)`).join('\n')}
      >
        {equipmentByWork(row)}
      </span>
    ),
  },
];

export function DailyEquipmentTable({ rows, limit, paper }: { rows: PortfolioDailyEquipment['rows']; limit?: number; paper?: boolean }) {
  if (!rows.length) return <p className="dsh-empty">Nenhum equipamento nos diários do período.</p>;
  return (
    <ListTable
      caption="Equipamentos dos diários por tipo, somando as obras"
      columns={dailyEquipmentColumns}
      items={rows}
      rowKey={row => row.key}
      limit={limit}
      paper={paper}
    />
  );
}

// ─── Mão de obra no Sienge (Diário de Obra, 14/12/2026) ─────────────────────────────────────────────────

const VIA_LINK = '#2a78d6';
const VIA_WILDCARD = '#f5a524';
const VIA_OUT = '#be123c';
const unlinkedText = (count: number | null) =>
  count === null ? '' : count > 0 ? plural(count, 'empresa sem ligação', 'empresas sem ligação') : 'todas as empresas ligadas';

function CrewBar({ crew }: { crew: Pick<PortfolioDailyCrewTotals, 'listed' | 'toSienge' | 'wildcard' | 'excluded'> }) {
  if (crew.listed <= 0) return <span className="muted">nenhum diário enviado com a mão de obra</span>;
  const linked = Math.max(0, crew.toSienge - crew.wildcard);
  return (
    <span className="pf-stackb" role="img" aria-label={`Mão de obra no Sienge: ${crewSummaryText(crew)}`}>
      {linked > 0 && <b style={{ flex: linked, background: VIA_LINK }} />}
      {crew.wildcard > 0 && <b style={{ flex: crew.wildcard, background: VIA_WILDCARD }} />}
      {crew.excluded > 0 && <b style={{ flex: crew.excluded, background: VIA_OUT }} />}
    </span>
  );
}
function CrewMeta({ crew }: { crew: Pick<PortfolioDailyCrewTotals, 'listed' | 'toSienge' | 'excluded'> }) {
  const share = crewShareLabel(crew);
  return (
    <span className="meta">
      <b>
        {int(crew.toSienge)} de {int(crew.listed)}
      </b>{' '}
      {share && <span className={`dsh-tag ${crewTone(crew)}`}>{share}</span>}
    </span>
  );
}

/** Mão de obra no Sienge por obra (14/12/2026): das pessoas da lista no envio, as que foram por ligação ou nome igual,
 * no coringa e de fora (pessoas·dia), nos diários enviados com a foto do envio; embaixo, as empresas da obra sem
 * ligação agora (âmbar quando há alguma). Só as obras com a seção `crew`. */
export function DailyCrewRows({
  rows,
  total,
  withTotal = true,
}: {
  rows: readonly PortfolioRow[];
  total: PortfolioTotals['daily'];
  withTotal?: boolean;
}) {
  const list = rows.filter(row => row.daily?.crew);
  if (!list.length) return <p className="dsh-empty">Nenhuma obra com diário enviado {CREW_SCOPE}.</p>;
  const t = total.crew;
  return (
    <>
      <div className="pf-rows">
        {list.map(row => {
          const c = row.daily!.crew!;
          const unlinked = unlinkedText(c.unlinkedCompanies);
          return (
            <div
              key={row.work.id}
              className="pf-rowx"
              title={`${row.work.name}\nMão de obra no Sienge: ${crewSummaryText(c)}, em ${plural(c.reports, 'diário enviado', 'diários enviados')}${
                unlinked ? `\n${unlinked} com o Sienge hoje` : ''
              }`}
            >
              <Name work={row.work} sub={plural(c.reports, 'diário com a mão de obra', 'diários com a mão de obra')} />
              <CrewBar crew={c} />
              <CrewMeta crew={c} />
              <span className="sub2">
                {int(c.wildcard)} no coringa · <span className={c.excluded ? 't-bad' : undefined}>{int(c.excluded)} de fora</span>
                {unlinked && (
                  <>
                    {' · '}
                    <span className={c.unlinkedCompanies ? 't-warn' : undefined}>{unlinked} com o Sienge</span>
                  </>
                )}
              </span>
            </div>
          );
        })}
        {withTotal && t.works > 1 && (
          <div className="pf-rowx total" title={`Mão de obra no Sienge, somando as obras: ${crewSummaryText(t)}`}>
            <span className="nm">
              Todas<small>{plural(t.works, 'obra', 'obras')}</small>
            </span>
            <CrewBar crew={t} />
            <CrewMeta crew={t} />
            <span className="sub2">
              {int(t.wildcard)} no coringa · <span className={t.excluded ? 't-bad' : undefined}>{int(t.excluded)} de fora</span>
              {t.unlinkedKnown > 0 && (
                <>
                  {' · '}
                  <span className={t.unlinked ? 't-warn' : undefined}>
                    {t.unlinked
                      ? `${plural(t.unlinked, 'empresa sem ligação', 'empresas sem ligação')} em ${plural(t.unlinkedWorks, 'obra', 'obras')}`
                      : 'todas as empresas ligadas'}
                  </span>
                </>
              )}
            </span>
          </div>
        )}
      </div>
      <Legend
        items={[
          { color: VIA_LINK, text: 'ligação ou nome igual' },
          { color: VIA_WILDCARD, text: 'coringa' },
          { color: VIA_OUT, text: 'de fora do Sienge' },
        ]}
      />
    </>
  );
}

const crewByWork = (row: PortfolioDailyCrewRow) => row.byWork.map(cell => `${codeOf(cell.work)} ${int(cell.personDays)}`).join(' · ');
export const dailyCrewColumns: ListColumn<PortfolioDailyCrewRow>[] = [
  { label: 'Empresa', text: true, width: 46, measure: row => row.name, cell: row => <span title={row.name}>{row.name}</span> },
  { label: 'Pessoas·dia', width: 18, hint: 'Pessoas somadas nos diários enviados do período', cell: row => <b>{int(row.personDays)}</b> },
  {
    label: 'Por obra',
    text: true,
    width: 36,
    measure: crewByWork,
    cell: row => (
      <span className="t-mut" title={row.byWork.map(cell => `${cell.work.name}: ${int(cell.personDays)}`).join('\n')}>
        {crewByWork(row)}
      </span>
    ),
  },
];

/** As empresas de fora (`excluded`) ou no coringa (`wildcard`) do Sienge, somando as obras: todas, por pessoas·dia. */
export function DailyCrewTable({
  rows,
  kind,
  limit,
  paper,
}: {
  rows: readonly PortfolioDailyCrewRow[];
  kind: 'excluded' | 'wildcard';
  limit?: number;
  paper?: boolean;
}) {
  if (!rows.length)
    return (
      <p className="dsh-empty">
        {kind === 'excluded' ? 'Ninguém ficou de fora do Sienge' : 'Ninguém foi no coringa'} {CREW_SCOPE} no período.
      </p>
    );
  return (
    <ListTable
      caption={kind === 'excluded' ? 'Empresas de fora do Sienge, somando as obras' : 'Empresas no coringa do Sienge, somando as obras'}
      columns={dailyCrewColumns}
      items={rows}
      rowKey={row => row.key}
      limit={limit}
      paper={paper}
    />
  );
}

// ─── Prazo · Custo · Qualidade · SST (01/12/2026) ───────────────────────────────────────────────────────

const PILLAR_ICON: Record<PillarCell['tone'], string> = { good: '✓', warn: '▲', bad: '!', neutral: '●' };

function PillarTd({ cell, what }: { cell: PillarCell | undefined; what: string }) {
  if (!cell)
    return (
      <td className="pc">
        <Dash reason={`Sem dado de ${what.toLowerCase()} nesta obra.`} />
      </td>
    );
  return (
    <td className="pc" title={cell.title}>
      <span className={`v ${toneText(cell.tone)}`}>{cell.main}</span>{' '}
      <span className={`pf-state ${cell.tone}`}>
        <span aria-hidden>{PILLAR_ICON[cell.tone]}</span> {PILLAR_TONE_LABEL[cell.tone]}
      </span>
      {cell.details.length > 0 && <span className="s">{cell.details.join(' · ')}</span>}
    </td>
  );
}

/** Uma linha por obra e "Todas", uma coluna por pilar: o número principal com o tom (cor, ícone e texto) e, embaixo,
 * os números de apoio. "—" quando a obra não tem dado do pilar. `rows` recebe um pedaço das obras (PDF); a linha
 * "Todas" sai com o último pedaço (`withTotal`). */
export function PillarsTable({
  pillars,
  rows,
  withTotal = true,
}: {
  pillars: PortfolioPillars;
  rows?: PortfolioPillars['rows'];
  withTotal?: boolean;
}) {
  const list = rows ?? pillars.rows;
  if (!pillars.pillars.length) return <p className="dsh-empty">Nenhum pilar com dado no período.</p>;
  return (
    <div className="pf-xscroll">
      <table className="pf-cmp pf-pil">
        <caption className="sr-only">Prazo, custo, qualidade e SST por obra</caption>
        <thead>
          <tr>
            <th scope="col">Obra</th>
            {pillars.pillars.map(key => (
              <th key={key} scope="col">
                {PILLAR_LABEL[key]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {list.map(row => (
            <tr key={row.work.id}>
              <td className="ob">
                <b>{row.work.name}</b>
                {row.work.code ? <small>{row.work.code}</small> : null}
              </td>
              {pillars.pillars.map(key => (
                <PillarTd key={key} cell={row.cells[key]} what={PILLAR_LABEL[key]} />
              ))}
            </tr>
          ))}
        </tbody>
        {withTotal && pillars.rows.length > 1 && (
          <tfoot>
            <tr className="total">
              <td className="ob">
                <b>Todas as obras</b>
              </td>
              {pillars.pillars.map(key => (
                <PillarTd key={key} cell={pillars.total[key]} what={PILLAR_LABEL[key]} />
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

// ─── Custo (1.1), 01/12/2026 ────────────────────────────────────────────────────────────────────────────

/** O custo por obra: real × planejado no peso vigente (a barra do IDP); com os reais (o papel consulta não os
 * recebe), o orçamento carregado, a parte apropriada aos pacotes e, quando houver, valor agregado × planejado e o
 * desvio; sem os reais, os pacotes com custo e os itens sem pacote. Em 01/12/2026 nenhuma obra tinha orçamento
 * apropriado aos pacotes (estava todo nos itens sem pacote): o quadro mostra o orçamento carregado e avisa que o
 * valor agregado aparece depois da apropriação na visão Custos. */
export function CostRows({
  rows,
  total,
  withTotal = true,
}: {
  rows: readonly PortfolioRow[];
  total: PortfolioTotals['cost'];
  withTotal?: boolean;
}) {
  const list = rows.filter(row => row.cost);
  if (!list.length) return <p className="dsh-empty">Nenhuma obra com custo na Linha de Balanço.</p>;
  const loadedTotal = total.budget + total.unassigned;
  return (
    <>
      <div className="pf-rows">
        {list.map(row => {
          const c = row.cost!;
          const measured = c.real !== undefined && c.planned !== undefined;
          const points = measured ? c.real! - c.planned! : undefined;
          const earned = c.money?.earned;
          const plannedValue = c.money?.plannedValue;
          const withValue = earned !== undefined && plannedValue !== undefined;
          const share = c.money ? appropriatedShare(c.money) : undefined;
          const weight = c.weighting === 'cost' ? 'peso por custo' : 'peso por duração';
          // Sem linha de base manual não há planejado (22/12/2026, regra do usuário): o motivo no lugar das barras.
          const noBaseline = c.status === 'no-baseline';
          const gap = noBaseline ? 'sem linha de base' : 'sem medição fechada até o fim do período';
          return (
            <div
              key={row.work.id}
              className="pf-rowx"
              title={`${row.work.name}\n${measured ? `Físico real ${pct(c.real!)} × planejado ${pct(c.planned!)} (${weight})` : noBaseline ? 'Sem linha de base' : 'Sem medição fechada'}${
                withValue ? `\nValor agregado ${reais(earned)} × valor planejado ${reais(plannedValue)}` : ''
              }`}
            >
              <Name work={row.work} sub={c.siengeLinked ? 'ligada ao Sienge' : 'sem Sienge'} />
              {measured ? (
                <span className="pf-bullet" role="img" aria-label={`Físico real ${pct(c.real!)}, planejado ${pct(c.planned!)}`}>
                  <span className="pl" style={{ width: `${clamp(c.planned!)}%` }} />
                  <span className="me" style={{ width: `${clamp(c.real!)}%` }} />
                </span>
              ) : (
                <span className="muted">{gap}</span>
              )}
              <span className="meta">
                {withValue ? (
                  <>
                    VA <b>{reais(earned)}</b> × VP {reais(plannedValue)}
                  </>
                ) : measured ? (
                  <>
                    <b>{pct(c.real!)}</b> × {pct(c.planned!)}
                  </>
                ) : null}{' '}
                {points !== undefined && (
                  <span className={`dsh-tag ${costDeviationTone(points)}`}>
                    {withValue ? signedReais(earned - plannedValue) : signedPoints(points)}
                  </span>
                )}
              </span>
              <span className="sub2">
                {c.money
                  ? `Orçamento carregado ${reais(loadedBudget(c.money))} · ${
                      share === undefined ? 'nenhum orçamento' : `${pct(share * 100)} apropriado aos pacotes`
                    } · `
                  : ''}
                {int(c.servicesWithCost)} de {plural(c.services, 'pacote', 'pacotes')} com custo ·{' '}
                {plural(c.unassignedItems, 'item sem pacote', 'itens sem pacote')} · {weight}
                {c.measurementDate
                  ? ` · ${c.measurementNumber !== undefined ? `medição ${c.measurementNumber}` : 'medição'} de ${formatDate(c.measurementDate)}`
                  : ''}
              </span>
            </div>
          );
        })}
        {withTotal && total.works > 1 && (
          <div className="pf-rowx total">
            <span className="nm">
              Todas<small>{plural(total.works, 'obra', 'obras')}</small>
            </span>
            <span className="muted">
              {total.withMoney
                ? `orçamento carregado ${reais(loadedTotal)}${
                    loadedTotal > 0 ? ` · ${pct((total.budget / loadedTotal) * 100)} apropriado aos pacotes` : ''
                  }`
                : `${int(total.siengeLinked)} de ${plural(total.works, 'obra ligada', 'obras ligadas')} ao Sienge`}
            </span>
            <span className="meta">
              {total.withEarned ? (
                <>
                  VA <b>{reais(total.earned)}</b> × VP {reais(total.plannedValue)} · {signedReais(total.earned - total.plannedValue)}
                </>
              ) : (
                <>
                  <b>{int(total.behind)}</b> de {int(total.withMeasurement)} atrás no físico
                </>
              )}
            </span>
            <span className="sub2">
              {int(total.servicesWithCost)} de {plural(total.services, 'pacote', 'pacotes')} com custo ·{' '}
              {plural(total.unassignedItems, 'item sem pacote', 'itens sem pacote')}
              {total.withMoney ? ` · ${int(total.siengeLinked)} de ${plural(total.works, 'obra ligada', 'obras ligadas')} ao Sienge` : ''}
            </span>
          </div>
        )}
      </div>
      {withTotal && total.withoutCost.length > 0 && (
        <p className="pf-nodata">
          Sem custo apropriado em nenhum pacote: {total.withoutCost.map(work => work.name).join(', ')}. O valor agregado aparece quando o
          orçamento for apropriado aos pacotes na visão Custos da Linha de Balanço.
        </p>
      )}
      <Legend
        items={[
          { color: PLANNED, text: 'físico planejado' },
          { color: REAL, text: 'físico real' },
          { text: 'VA = valor agregado; VP = valor planejado' },
        ]}
      />
    </>
  );
}
