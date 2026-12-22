import {
  DAILY_EQUIPMENT_STATUS,
  DAILY_EQUIPMENT_STATUS_LABEL,
  DAILY_SHIFT_KEYS,
  DAILY_SHIFT_LABEL,
  DAILY_WEATHER_KEYS,
  DAILY_WEATHER_LABEL,
} from '@/domain/daily-report';
import { FREQUENCY_LABEL } from '@/domain/equipment-checklist';
import { lobDurationsText, planDurationText } from '@/domain/lob-agent-summary';
import { formatDate } from '@/shared/format';
import { fvsNcTallyText } from '@/domain/fvs-ncs-week';
import {
  blockDurations,
  CREW_SCOPE,
  crewSummaryText,
  dailyResponsiblesText,
  DAILY_REMINDER_TIMES,
  idpCurrentText,
  idpCurrentView,
} from '../extras/extras-summary';
import type { DailyCrewBlock } from '../extras/types';
import { dayMonth, monthShort, pct, PORTFOLIO_MODULES, signedDays, signedPoints, type PortfolioModule } from '../model';
import { scaleLabel } from '../period';
import { costControlLine, costControlPortfolioText } from '../cost-control-block';
import { daysText, presencePortfolioText, presenceSummaryText } from '../presence-panel';
import { appropriatedShare, checklistOnTime, coverageText, idpLabel, loadedBudget, missingText, reaisShort, signedReais } from './extras';
import { PILLAR_LABEL, pillarText } from './pillars';
import type { PortfolioData, PortfolioRow, PortfolioWork } from './types';

/** O Dashboard geral em texto para a Claudia (08/11/2026, ferramenta `panorama_obras`): compacto, em pt-BR, com os
 * rótulos da página (`portfolio-charts.tsx`, `portfolio-overview.tsx`), e nunca maior que `PORTFOLIO_TEXT_LIMIT`.
 * Ordem: período, quadros, a frase e os cartões do topo; uma linha por obra com os números de cada quadro mostrado
 * ("sem dado" quando a obra não tem o módulo no período, "erro" quando a leitura falhou; quadro escondido não
 * aparece); depois as causas somando as obras (até 8, como o PDF), os empreiteiros em mais de uma obra (até 10),
 * os responsáveis terceiros e os tipos de apontamento de segurança (os que o geral calcula: até 6 cada). Desde
 * 12/11/2026, cada obra traz também Linha de Balanço e legalização (IDP, sem reais; desde 02/12/2026, as durações da
 * linha de base e do planejamento em meses), Quadro de Restrições, histograma, produtividade e checklist, e o fim do
 * texto lista os serviços medidos em mais de uma obra e os responsáveis com mais cards vencidos. Desde 23/11/2026, histograma e produtividade dizem o último dia lançado e,
 * com até `DETAIL_MAX_WORKS` obras, cada obra traz o detalhe dos quadros de controles. Desde 01/12/2026 (etiqueta
 * obrigatória da restrição), o fim do texto traz também os cards em aberto por etiqueta (MAT, MO, SST, Método e, se
 * houver, "Sem etiqueta") somando as obras, com os vencidos, e o detalhe de cada obra traz a mesma quebra.
 *
 * Desde 01/12/2026 (premissa "todo dado no Dashboard geral" e pedido "prazo, custo, qualidade e SST"): cada obra traz
 * o Diário de Obra e o custo (reais só quando a pessoa pode vê-los); o texto ganha o quadro "Prazo · Custo ·
 * Qualidade · SST" logo depois dos cartões e, no fim, as listas somando as obras (empresas e funções do histograma,
 * serviços medidos, empreiteiros, serviços a medir, o diário somado, ocorrências e equipamentos), cada uma com as
 * primeiras linhas e quantas existem.
 *
 * Desde 03/12/2026, a lista de presença (3.2): cada obra traz a linha de resumo dela (listas copiadas, dias com lista,
 * presentes, marcas, quem trabalhou bloqueado, marcas à mão, listas do grupo e e-mails; na versão curta, só o
 * essencial; com o detalhe, os primeiros nomes de quem trabalhou bloqueado) e o fim do texto, a soma das obras, sem
 * nomes. A lista inteira, com os nomes, sai pela ferramenta `consultar_lista_presenca`.
 *
 * Desde 19/12/2026, o controle de custos (2.1): cada obra traz a linha da última foto (`costControlLine`, a mesma do
 * Dashboard geral e do resumo semanal: orçado, realizado até o corte, comprometido, tendência e desvio, IDC, corte e a
 * foto) e o fim do texto, a soma das obras; só vem para quem tem o módulo `custos`. Os pacotes saem por `consultar_custos`.
 *
 * Desde 10/12/2026 (pendências C2 e C5 da etapa 1 das NCs da FVS): o curto prazo de cada obra diz as NCs da FVS
 * programadas no período (só quando há alguma) e a parte do curto prazo somando as obras diz as NCs de todas e os
 * empreiteiros ligados ao Hub (empresas do cadastro de equipes ligadas ao portal), no total e por obra.
 *
 * Desde 12/12/2026 (IDP sobre o previsto): a Linha de Balanço de cada obra traz, logo depois do IDP, "IDP sobre o
 * previsto X,XX (faixa)", o real ÷ previsto pelo cronograma atual na mesma data e no mesmo peso (na versão completa,
 * também o real × previsto). Desde 22/12/2026 (regra do usuário) a obra sem linha de base manual não tem IDP e sai
 * "IDP — (sem linha de base)".
 *
 * Desde 14/12/2026 (empresa sem ligação com o Sienge): o Diário de Obra de cada obra diz a mão de obra como foi ao
 * Sienge nos diários enviados desde 14/12/2026 (na lista × no Sienge, no coringa e de fora, em pessoas·dia) e as
 * empresas sem ligação hoje; com o detalhe, as empresas de fora e no coringa. O fim do texto traz a soma das obras e
 * as duas listas de empresas.
 *
 * Se o texto completo passar do limite, sai a versão curta (sem os detalhes secundários de cada quadro e com as
 * listas menores); se ainda passar, as últimas obras saem com o aviso de quantas ficaram de fora. Puro. */

export const PORTFOLIO_TEXT_LIMIT = 10_000;
const PARETO_SHOWN = 8;
const COMPANIES_SHOWN = 10;
const SAFETY_TYPES_SHOWN = 8;
const SHORT_LISTS = 5;
/** Com até este número de obras no comparativo, cada obra sai com o detalhe dos quadros de controles que os
 * blocos já trazem (23/11/2026): empresas do histograma, serviços da produtividade, equipamentos com checklist
 * vencido, cards por coluna, por responsável e por etiqueta e a entrega da legalização. Com mais obras o detalhe fica de fora,
 * para o comparativo não estourar o limite e cair na versão curta. */
export const DETAIL_MAX_WORKS = 3;
const DETAIL_SERVICES = 8;
const DETAIL_COMPANIES = 8;
/** Quantas linhas de cada lista somando as obras o texto traz (completo / curto). */
const LIST_FULL = 10;
const LIST_SHORT = 4;

/** O que `composePortfolio` entrega além de `PortfolioData` (opcional: o texto também sai só com os dados). */
export interface PortfolioTextExtras {
  shown?: readonly PortfolioModule[];
  withoutCompany?: readonly PortfolioWork[];
  unavailable?: readonly { module: PortfolioModule; message: string }[];
}

const integer = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const int = (value: number) => integer.format(Math.round(value));
const plural = (count: number, one: string, many: string) => `${int(count)} ${count === 1 ? one : many}`;
const rate = (value: number) => value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const label = (module: PortfolioModule) => PORTFOLIO_MODULES.find(m => m.id === module)!.label;
const workName = (work: PortfolioWork) => (work.code ? `${work.name} (${work.code})` : work.name);
const names = (works: readonly PortfolioWork[]) => works.map(workName).join(', ');
/** "+2 no período" / "−1 no período" / "= no período". */
const change = (now: number, before: number) => {
  const diff = now - before;
  return diff ? `${signedDays(diff)} no período` : 'sem variação no período';
};

/** Os quadros mostrados: os informados, ou os que aparecem em alguma linha ou cartão. */
function shownOf(data: PortfolioData & PortfolioTextExtras): PortfolioModule[] {
  if (data.shown) return [...data.shown];
  const seen = new Set<PortfolioModule>(data.kpis.map(kpi => kpi.module).filter((m): m is PortfolioModule => !!m));
  for (const row of data.rows) for (const m of PORTFOLIO_MODULES) if (row.status[m.id].kind !== 'hidden') seen.add(m.id);
  return PORTFOLIO_MODULES.filter(m => seen.has(m.id)).map(m => m.id);
}

// ─── Uma obra ───────────────────────────────────────────────────────────────────────────────────────────

function shortText(row: PortfolioRow, compact: boolean): string {
  const s = row.short!;
  const c = s.current;
  const parts: string[] = [];
  if (c.percent === undefined) parts.push(`PPC do período — (${c.openWeeks > 0 ? 'semana em aberto' : 'sem linha no período'})`);
  else {
    const extra = [`${int(c.fulfilled)} de ${int(c.planned)}`];
    if (s.position !== undefined) extra.push(`${s.position}º`);
    if (Math.round(c.percent) < 70) extra.push('abaixo de 70%');
    parts.push(`PPC do período ${pct(c.percent)} (${extra.join(', ')})`);
  }
  if (s.delta !== undefined)
    parts.push(
      `vs anterior ${signedPoints(s.delta)}${!compact && s.previous?.percent !== undefined ? ` (${s.previous.label}: ${pct(s.previous.percent)})` : ''}`,
    );
  if (s.overall.percent !== undefined) parts.push(`PPC geral ${pct(s.overall.percent)}${s.early ? ' (em início)' : ''}`);
  const failures = s.causes.reduce((total, item) => total + item.total, 0);
  const top = [...s.causes].sort((a, b) => b.total - a.total || a.cause.localeCompare(b.cause, 'pt-BR'))[0];
  parts.push(failures ? `Não com causa ${int(failures)} (principal: ${top.cause}, ${int(top.total)})` : 'nenhum Não com causa');
  if (s.fvsNcs?.planned) parts.push(`NCs da FVS ${fvsNcTallyText(s.fvsNcs)}`);
  return parts.join(', ');
}

function longTermText(row: PortfolioRow, end: string, compact: boolean): string {
  const lt = row.longTerm!;
  const parts: string[] = [];
  if (lt.measured === undefined) parts.push(`sem medição até ${end}; planejado ${pct(lt.planned)}`);
  else
    parts.push(
      `medido × plan. ${pct(lt.measured)} × ${pct(lt.planned)}${lt.delta !== undefined ? ` (desvio ${signedPoints(lt.delta)})` : ''}`,
    );
  if (!compact) {
    if (lt.measuredGain !== undefined || lt.plannedGain)
      parts.push(
        `avanço no período ${lt.measuredGain !== undefined ? `medido ${signedPoints(lt.measuredGain)} × ` : ''}plan. ${signedPoints(lt.plannedGain)}`,
      );
    if (lt.lastMeasurement) parts.push(`medição de ${formatDate(lt.lastMeasurement)}`);
    if (lt.plannedSource === 'plan') parts.push('planejado pelo plano vivo, sem linha de base');
  }
  if (lt.slip !== undefined && lt.slip !== 0)
    parts.push(`prazo ${signedDays(lt.slip)} dias vs linha de base (${lt.slip > 0 ? 'atraso' : 'adiantado'})`);
  return parts.join(', ');
}

function wagonsText(row: PortfolioRow, compact: boolean): string {
  const w = row.wagons!;
  const parts = [plural(w.total, 'vagão', 'vagões'), `takt vencido ${int(w.taktOverdue)}`, `restr. vencidas ${int(w.restrictionsOverdue)}`];
  if (!compact) parts.push(`restr. resolvidas no período ${int(w.restrictionsResolved)}`, `dívidas abertas ${int(w.openDebts)}`);
  return parts.join(', ');
}

function mediumText(row: PortfolioRow, compact: boolean): string {
  const m = row.medium!;
  const head = `${int(m.late)} ${m.late === 1 ? 'atrasada' : 'atrasadas'} (plano de ${monthShort(m.planMonth)})`;
  if (compact) return head;
  return [
    head,
    `${int(m.done)} concluídas, ${int(m.inProgress)} em andamento, ${int(m.notStarted)} não iniciadas`,
    m.finishVariance === undefined ? 'sem linha de base' : `término ${signedDays(m.finishVariance)} d.u. vs linha de base`,
    `${int(m.overloaded)} superaloc.`,
  ].join(', ');
}

function terminalityText(row: PortfolioRow, compact: boolean): string {
  const t = row.terminality!;
  const parts = [`em aberto ${int(t.open)} (${change(t.open, t.openAtStart)})`, `abertas / resolv. ${int(t.opened)} / ${int(t.resolved)}`];
  if (!compact) {
    if (t.averageDaysToResolve !== undefined) parts.push(`tempo médio ${plural(Math.round(t.averageDaysToResolve), 'dia', 'dias')}`);
    parts.push(`${t.percentLabel} resolvidas desde a primeira`);
  }
  return parts.join(', ');
}

function safetyText(row: PortfolioRow, compact: boolean): string {
  const s = row.safety!;
  const parts = [
    `em aberto ${int(s.open)} (${change(s.open, s.openAtStart)})`,
    `feitos / finaliz. ${int(s.opened)} / ${int(s.resolved)}`,
    `> 7 dias ${int(s.openOver7)}`,
  ];
  if (!compact && s.averageDaysToResolve !== undefined)
    parts.push(`tempo médio ${plural(Math.round(s.averageDaysToResolve), 'dia', 'dias')}`);
  // Risco de morte em aberto no sábado final (23/11/2026): só aparece quando existe, com a idade do mais antigo.
  if (s.death.open)
    parts.push(`risco de morte em aberto ${int(s.death.open)} (o mais antigo há ${plural(s.death.oldestOpenDays ?? 0, 'dia', 'dias')})`);
  // Média de dias para resolver os apontamentos com risco de morte finalizados no período (09/12/2026, cartão novo
  // do quadro): só na versão completa, como o tempo médio geral.
  if (!compact && s.death.resolved && s.death.averageDaysToResolve !== undefined)
    parts.push(
      `risco de morte finalizados ${int(s.death.resolved)} (tempo médio ${plural(Math.round(s.death.averageDaysToResolve), 'dia', 'dias')})`,
    );
  return parts.join(', ');
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

function balanceText(row: PortfolioRow, compact: boolean, detail: boolean): string {
  const { lob, legalization } = row.balance!;
  const parts: string[] = [];
  if (lob) {
    if (lob.idp === undefined)
      parts.push(
        lob.status === 'no-baseline'
          ? 'IDP — (sem linha de base)'
          : lob.status === 'no-measurement'
            ? 'IDP — (sem medição fechada)'
            : 'IDP — (nada planejado)',
      );
    else {
      const extra = lob.real !== undefined && lob.planned !== undefined ? `real × plan. ${pct(lob.real)} × ${pct(lob.planned)}` : '';
      const when = !compact && lob.measurementDate ? `medição de ${formatDate(lob.measurementDate)}` : '';
      const weight = compact ? '' : lob.weighting === 'cost' ? 'peso por custo' : 'peso por duração';
      parts.push(
        `IDP ${idpLabel(lob.idp).replace(' · ', ' (')})${[extra, when, weight]
          .filter(Boolean)
          .map(t => `, ${t}`)
          .join('')}`,
      );
      // IDP sobre o previsto (12/12/2026), junto do IDP.
      const second = idpCurrentView(lob);
      if (second)
        parts.push(
          `${idpCurrentText(lob)}${!compact && lob.real !== undefined ? `, real × previsto ${pct(lob.real)} × ${pct(second.current)}` : ''}`,
        );
    }
    // As durações da linha de base e do planejamento (02/12/2026): a frase inteira; na versão curta, só o planejamento
    // contra a linha de base.
    const durations = blockDurations(lob);
    const said = compact ? planDurationText(durations) : lowerFirst(lobDurationsText(durations));
    if (said) parts.push(said);
  }
  if (legalization) {
    const l = legalization;
    parts.push(
      `legalização ${l.milestones.done}/${l.milestones.total} marcos, ${int(l.late)} ${l.late === 1 ? 'atrasada' : 'atrasadas'}${
        !compact && l.next ? `, próximo marco ${l.next.name} em ${formatDate(l.next.date)}` : ''
      }`,
    );
    if (detail) {
      parts.push(`tarefas ${int(l.tasks.done)}/${int(l.tasks.total)} concluídas`);
      if (l.deliveryDate && l.forecast)
        parts.push(
          `entrega contratual ${formatDate(l.deliveryDate)} × prevista ${formatDate(l.forecast)} (${
            l.lateDays > 0
              ? `${plural(l.lateDays, 'dia útil', 'dias úteis')} de atraso`
              : l.lateDays < 0
                ? `${plural(-l.lateDays, 'dia útil', 'dias úteis')} de folga`
                : 'no prazo'
          })`,
        );
      else if (l.deliveryDate) parts.push(`entrega contratual ${formatDate(l.deliveryDate)}`);
    }
  }
  return parts.join('; ');
}

/** "MAT 5 (2); MO 3 (0); SST 0 (0); Método 1 (1)": abertos e, entre parênteses, vencidos de cada etiqueta (01/12/2026). */
const tagCounts = (tags: readonly { label: string; open: number; overdue: number }[]) =>
  tags.map(item => `${item.label} ${int(item.open)} (${int(item.overdue)})`).join('; ');

function restrictionsText(row: PortfolioRow, compact: boolean, detail: boolean): string {
  const r = row.restrictions!;
  const parts = [`em aberto ${int(r.open)}`, `vencidos ${int(r.overdue)}`, `começo atrasado ${int(r.startOverdue)}`];
  if (!compact) parts.push(`concluídos / criados no período ${int(r.doneInPeriod)} / ${int(r.createdInPeriod)}`);
  if (detail) {
    parts.push(
      `por coluna: A fazer ${int(r.byStatus.todo)}, Fazendo ${int(r.byStatus.doing)}, Pausado ${int(r.byStatus.paused)}`,
      `cancelados no período ${int(r.cancelledInPeriod)}`,
    );
    if (r.byResponsible.length)
      parts.push(
        `responsáveis com mais cards em aberto: ${r.byResponsible.map(p => `${p.name} ${int(p.open)} (${int(p.overdue)} ${p.overdue === 1 ? 'vencido' : 'vencidos'})`).join('; ')}`,
      );
    if (r.byTag?.length) parts.push(`por etiqueta, em aberto (vencidos): ${tagCounts(r.byTag)}`);
  }
  return parts.join(', ');
}

/** O último dia lançado até o fim do período, com o ano: é o que responde "quando foi o último lançamento da
 * obra" (23/11/2026). Sai também na versão curta, porque a obra parada é justamente a que tem zero dia no período. */
const lastLaunchText = (day: string) => `último lançamento em ${formatDate(day)}`;

function headcountText(row: PortfolioRow, compact: boolean, detail: boolean): string {
  const h = row.headcount!;
  const parts = [`efetivo médio ${int(h.dailyAverage)} por dia útil`, `dias lançados ${coverageText(h.coverage)}`];
  if (h.lastDay) parts.push(lastLaunchText(h.lastDay));
  if (!compact) {
    parts.push(`${pct(h.contractorShare * 100)} empreiteiros`, `pico ${int(h.peak)}${h.peakDay ? ` em ${dayMonth(h.peakDay)}` : ''}`);
    if (h.coverage.missingCount) parts.push(missingText(h.coverage));
  }
  if (!compact) parts.push(`${int(h.manDays)} homens-dia`, plural(h.notes ?? 0, 'observação', 'observações'));
  if (detail) {
    if (h.companies.length)
      parts.push(
        `empresas com mais homens-dia: ${h.companies
          .slice(0, DETAIL_COMPANIES)
          .map(c => `${c.name} ${int(c.manDays)} Hd (média de ${int(c.averagePresent)} nos dias em que esteve${c.own ? ', própria' : ''})`)
          .join('; ')}${h.companies.length > DETAIL_COMPANIES ? ` (e mais ${h.companies.length - DETAIL_COMPANIES})` : ''}`,
      );
    if (h.roles?.length)
      parts.push(
        `funções com mais homens-dia: ${h.roles
          .slice(0, DETAIL_COMPANIES)
          .map(r => `${r.name} ${int(r.manDays)} Hd`)
          .join('; ')}${h.roles.length > DETAIL_COMPANIES ? ` (e mais ${h.roles.length - DETAIL_COMPANIES})` : ''}`,
      );
  }
  return parts.join(', ');
}

function productionText(row: PortfolioRow, compact: boolean, detail: boolean): string {
  const p = row.production!;
  const parts = [
    `dias lançados ${coverageText(p.coverage)}`,
    `produção medida ${p.measuredShare === undefined ? '—' : pct(p.measuredShare * 100)}`,
  ];
  if (p.lastDay) parts.push(lastLaunchText(p.lastDay));
  if (!compact) {
    parts.push(
      `${int(p.entries)} lançamentos, ${int(p.manDays)} homens-dia (${int(p.professionals ?? 0)} de profissionais, ${int(p.helpers ?? 0)} de ajudantes)`,
      plural(p.notes ?? 0, 'observação', 'observações'),
    );
    if (p.coverage.missingCount) parts.push(missingText(p.coverage));
  }
  if (detail && p.services.length) {
    const services = p.services.slice(0, DETAIL_SERVICES);
    parts.push(
      `serviços medidos com mais homens-dia (${services.length} de ${p.services.length}): ${services
        .map(s => `${s.name} ${rate(s.perManDay)} ${s.unit}/Hd (${rate(s.quantity)} ${s.unit} em ${int(s.manDays)} Hd)`)
        .join('; ')}`,
    );
  }
  return parts.join(', ');
}

function dailyText(row: PortfolioRow, compact: boolean, detail: boolean): string {
  const d = row.daily!;
  const parts = [
    `${plural(d.reports, 'diário', 'diários')} (${int(d.sent)} enviados ao Sienge, ${int(d.drafts)} rascunhos${
      d.failed ? `, ${plural(d.failed, 'recusado', 'recusados')} pelo Sienge` : ''
    })`,
    `dias com diário ${coverageText(d.coverage)}`,
  ];
  if (d.lastDay) parts.push(`último diário em ${formatDate(d.lastDay)}`);
  // Responsáveis pelo diário (20/12/2026): quem recebe o lembrete hoje, ou "sem responsável" na obra ligada ao Sienge;
  // na versão curta, só a conta (os nomes saem por consultar_diario).
  if (d.responsibles)
    parts.push(
      compact && d.responsibles.names.length
        ? plural(d.responsibles.names.length, 'responsável pelo lembrete', 'responsáveis pelo lembrete')
        : `responsáveis pelo ${DAILY_REMINDER_TIMES}: ${dailyResponsiblesText(d.responsibles)}`,
    );
  if (!compact) {
    parts.push(d.lastSentDay ? `último enviado em ${formatDate(d.lastSentDay)}` : 'nenhum enviado');
    if (d.coverage.missingCount) parts.push(missingText(d.coverage).replace('lançamento', 'diário'));
    parts.push(
      `clima: ${DAILY_WEATHER_KEYS.map(key => `${DAILY_WEATHER_LABEL[key]} ${int(d.weather[key] ?? 0)}`).join(', ')}`,
      `chuva ${rate(d.rainfall)} mm em ${plural(d.rainfallDays, 'diário', 'diários')}`,
      `atividades ${int(d.tasks)} (${int(d.tasksFromPlan)} do curto prazo)`,
      `ocorrências ${int(d.events)}`,
      `fotos ${int(d.photos)} (${int(d.photosPending)} pendentes no Sienge)`,
    );
  }
  if (d.crew) parts.push(crewText(d.crew, compact, detail));
  if (detail) {
    parts.push(`turnos: ${DAILY_SHIFT_KEYS.map(key => `${DAILY_SHIFT_LABEL[key]} ${int(d.shifts[key] ?? 0)}`).join(', ')}`);
    parts.push(
      `equipamentos (quantidade × dias): ${DAILY_EQUIPMENT_STATUS.map(key => `${DAILY_EQUIPMENT_STATUS_LABEL[key]} ${int(d.equipment[key] ?? 0)}`).join(', ')}`,
    );
  }
  return parts.join(', ');
}

/** Mão de obra no Sienge da obra (14/12/2026): na lista × no Sienge, no coringa e de fora, em pessoas·dia, nos
 * diários enviados desde 14/12/2026, e as empresas sem ligação hoje; com o detalhe, as empresas de fora e no coringa. */
function crewText(crew: DailyCrewBlock, compact: boolean, detail: boolean): string {
  const unlinked = crew.unlinkedCompanies === null ? '' : `empresas sem ligação com o Sienge hoje ${int(crew.unlinkedCompanies)}`;
  if (!crew.reports) return [`mão de obra no Sienge: nenhum diário enviado ${CREW_SCOPE} no período`, unlinked].filter(Boolean).join(', ');
  const parts = [
    `mão de obra no Sienge ${compact ? '' : `(pessoas·dia ${CREW_SCOPE}, ${plural(crew.reports, 'diário', 'diários')}) `}${crewSummaryText(crew)}`,
  ];
  if (unlinked) parts.push(unlinked);
  if (detail) {
    const names = (list: DailyCrewBlock['excludedCompanies']) =>
      list
        .slice(0, DETAIL_COMPANIES)
        .map(item => `${item.name} ${int(item.personDays)}`)
        .join('; ');
    if (crew.excludedCompanies.length) parts.push(`de fora do Sienge (${crew.excludedCompanies.length}): ${names(crew.excludedCompanies)}`);
    if (crew.wildcardCompanies.length) parts.push(`no coringa (${crew.wildcardCompanies.length}): ${names(crew.wildcardCompanies)}`);
  }
  return parts.join(', ');
}

/** A lista de presença da obra (03/12/2026): a linha de resumo do bloco; curta, só o essencial; com o detalhe, os
 * primeiros de quem trabalhou bloqueado. */
const PRESENCE_DETAIL_PEOPLE = 5;
function presenceText(row: PortfolioRow, compact: boolean, detail: boolean): string {
  const p = row.presence!;
  if (compact)
    return [
      plural(p.lists, 'lista copiada', 'listas copiadas'),
      `dias com lista ${coverageText(p.coverage)}`,
      `${plural(p.blocked.length, 'pessoa trabalhou bloqueada', 'pessoas trabalharam bloqueadas')}`,
      plural(p.manual.length, 'marca à mão', 'marcas à mão'),
      plural(p.postTotals.flags, 'pessoa a conferir', 'pessoas a conferir'),
    ].join(', ');
  const parts = [presenceSummaryText(p)];
  if (detail && p.blocked.length)
    parts.push(
      `bloqueados: ${p.blocked
        .slice(0, PRESENCE_DETAIL_PEOPLE)
        .map(person => `${person.name} (${person.company}, ${daysText(person.days, 3)})`)
        .join('; ')}${p.blocked.length > PRESENCE_DETAIL_PEOPLE ? `; e mais ${p.blocked.length - PRESENCE_DETAIL_PEOPLE}` : ''}`,
    );
  return parts.join(', ');
}

/** O custo da obra: reais só quando a pessoa os recebe (`money`); o papel consulta vê percentuais e contagens. */
function costText(row: PortfolioRow, compact: boolean): string {
  const c = row.cost!;
  const parts: string[] = [];
  if (c.real !== undefined && c.planned !== undefined)
    parts.push(
      `físico real × plan. ${pct(c.real)} × ${pct(c.planned)} (${signedPoints(c.real - c.planned)}, ${
        c.weighting === 'cost' ? 'peso por custo' : 'peso por duração'
      })`,
    );
  else parts.push(c.status === 'no-baseline' ? 'sem linha de base (sem planejado)' : 'sem medição fechada');
  if (c.money?.earned !== undefined && c.money.plannedValue !== undefined)
    parts.push(
      `VA × VP ${reaisShort(c.money.earned)} × ${reaisShort(c.money.plannedValue)} (desvio ${signedReais(c.money.earned - c.money.plannedValue)})`,
    );
  if (c.money) {
    const share = appropriatedShare(c.money);
    parts.push(
      `orçamento carregado ${reaisShort(loadedBudget(c.money))}${share !== undefined ? ` (${pct(share * 100)} apropriado aos pacotes)` : ''}`,
    );
  }
  parts.push(`pacotes com custo ${int(c.servicesWithCost)}/${int(c.services)}`);
  if (!compact) parts.push(`${int(c.unassignedItems)} itens sem pacote`, c.siengeLinked ? 'ligada ao Sienge' : 'sem ligação ao Sienge');
  return parts.join(', ');
}

function checklistText(row: PortfolioRow, compact: boolean, detail: boolean): string {
  const c = row.checklist!;
  const parts = [`vencidos hoje ${int(c.pending)} de ${int(c.due)} (${int(checklistOnTime(c))} em dia)`];
  if (!compact) parts.push(plural(c.equipment, 'equipamento', 'equipamentos'), `${int(c.runsInPeriod)} inspeções no período`);
  parts.push(`não conformidades no período ${int(c.nonConformities)}`);
  if (detail) {
    parts.push(`${int(c.runsWithNonConformity)} inspeções com não conformidade`);
    if (c.pendingList.length)
      parts.push(
        `faltam hoje (${c.pendingList.length} de ${int(c.pending)}): ${c.pendingList
          .map(item => `${item.equipment} — ${FREQUENCY_LABEL[item.frequency]} · ${item.model}`)
          .join('; ')}`,
      );
  }
  return parts.join(', ');
}

function moduleText(row: PortfolioRow, module: PortfolioModule, end: string, compact: boolean, detail: boolean): string | undefined {
  const status = row.status[module];
  if (status.kind === 'hidden') return undefined;
  const name = module === 'seguranca' ? 'Segurança' : label(module);
  if (status.kind === 'error') return `${name}: erro (${status.message})`;
  if (status.kind === 'loading') return `${name}: carregando`;
  const body =
    module === 'curto-prazo' && row.short
      ? shortText(row, compact)
      : module === 'longo-prazo' && row.longTerm
        ? longTermText(row, end, compact)
        : module === 'vagoes' && row.wagons
          ? wagonsText(row, compact)
          : module === 'medio-prazo' && row.medium
            ? mediumText(row, compact)
            : module === 'terminalidade' && row.terminality
              ? terminalityText(row, compact)
              : module === 'seguranca' && row.safety
                ? safetyText(row, compact)
                : module === 'balanco' && row.balance
                  ? balanceText(row, compact, detail)
                  : module === 'custo' && row.cost
                    ? costText(row, compact)
                    : module === 'controle-custos' && row.costControl
                      ? costControlLine(row.costControl)
                      : module === 'diario' && row.daily
                        ? dailyText(row, compact, detail)
                        : module === 'restricoes' && row.restrictions
                          ? restrictionsText(row, compact, detail)
                          : module === 'histograma' && row.headcount
                            ? headcountText(row, compact, detail)
                            : module === 'presenca' && row.presence
                              ? presenceText(row, compact, detail)
                              : module === 'produtividade' && row.production
                                ? productionText(row, compact, detail)
                                : module === 'checklist' && row.checklist
                                  ? checklistText(row, compact, detail)
                                  : undefined;
  return `${name}: ${body ?? 'sem dado'}`;
}

function workLine(row: PortfolioRow, shown: readonly PortfolioModule[], end: string, compact: boolean, detail: boolean): string {
  const modules = shown.flatMap(module => moduleText(row, module, end, compact, detail) ?? []);
  return `- ${workName(row.work)} · ${row.stateLabel}${modules.length ? ` · ${modules.join(' · ')}` : ''}`;
}

// ─── Tudo junto ─────────────────────────────────────────────────────────────────────────────────────────

function compose(data: PortfolioData & PortfolioTextExtras, compact: boolean, workLimit = data.rows.length): string {
  const { period } = data;
  const shown = shownOf(data);
  const end = dayMonth(period.end);
  const out: string[] = [];

  const range = period.scale === 'personalizado' ? '' : `, de ${formatDate(period.start)} a ${formatDate(period.end)}`;
  out.push(
    `Dashboard geral · ${scaleLabel(period.scale)}: ${period.label} (${plural(period.weeks.length, 'semana', 'semanas')}${range}${
      period.partial ? ', em andamento' : ''
    }). Retratos em ${end}.${period.previous ? ` Período anterior: ${period.previous.label}.` : ''}`,
  );
  out.push(`Quadros: ${shown.length ? shown.map(label).join(', ') : 'nenhum'}.`);
  out.push(`Resumo: ${data.sentence.map(segment => segment.text).join('')}`);
  if (data.kpis.length)
    out.push(
      `Cartões: ${data.kpis
        .map(kpi => `${kpi.label}: ${kpi.value}${kpi.tag ? ` (${kpi.tag.text})` : ''}${kpi.hint ? ` — ${kpi.hint}` : ''}`)
        .join(' | ')}`,
    );
  for (const item of data.unavailable ?? []) out.push(`Indisponível em ${label(item.module)}: ${item.message}`);
  // Prazo · Custo · Qualidade · SST (01/12/2026): "Todas" sempre; uma linha por obra só na versão completa (os números
  // de cada obra também estão nas linhas do comparativo).
  const pillars = data.pillars;
  if (pillars?.pillars.length) {
    out.push(
      `Prazo · Custo · Qualidade · SST, todas as obras: ${pillars.pillars.map(key => pillarText(key, pillars.total[key])).join(' | ')}`,
    );
    if (!compact)
      for (const row of pillars.rows.slice(0, workLimit))
        out.push(
          `- ${row.work.code || row.work.name}: ${pillars.pillars
            .map(key => `${PILLAR_LABEL[key]} ${row.cells[key] ? `${row.cells[key]!.main} (${toneWord(row.cells[key]!.tone)})` : '—'}`)
            .join(' | ')}`,
        );
  }

  out.push('');
  out.push(
    `Obras no comparativo (${int(data.rows.length)}), uma por linha; "sem dado" = a obra não tem o módulo até o fim do período, "erro" = a leitura falhou:`,
  );
  const rows = data.rows.slice(0, workLimit);
  const detail = !compact && data.rows.length <= DETAIL_MAX_WORKS;
  for (const row of rows) out.push(workLine(row, shown, end, compact, detail));
  if (rows.length < data.rows.length) {
    const left = data.rows.slice(rows.length).map(row => row.work.code || row.work.name);
    out.push(`… e mais ${plural(left.length, 'obra', 'obras')} fora deste texto (${left.join(', ')}); peça menos obras ou menos quadros.`);
  }
  if (data.notStarted.length) out.push(`Só começam depois do período: ${names(data.notStarted)}.`);
  if (data.withoutCompany?.length) out.push(`Sem o empreiteiro escolhido (fora do comparativo): ${names(data.withoutCompany)}.`);

  if (shown.includes('curto-prazo')) {
    const limit = compact ? SHORT_LISTS : PARETO_SHOWN;
    const pareto = data.pareto;
    out.push('');
    if (!pareto.rows.length) out.push('Causas no período, somando as obras: nenhum Não com causa.');
    else {
      out.push(
        `Causas no período, somando as obras (${int(pareto.failures)} Não com causa; ${Math.min(limit, pareto.rows.length)} de ${pareto.rows.length}):`,
      );
      pareto.rows
        .slice(0, limit)
        .forEach((row, index) =>
          out.push(
            `${index + 1}. ${row.cause}: ${int(row.total)} (${pct(row.share)}, acumulado ${pct(row.accumulated)}${row.vital ? ', entre as que somam 80%' : ''}); mais em ${row.top.work.name} (${int(row.top.total)})`,
          ),
        );
    }
    const companies = data.companies.rows;
    if (companies.length) {
      const shownCompanies = companies.slice(0, compact ? SHORT_LISTS : COMPANIES_SHOWN);
      const byId = new Map(data.companies.works.map(work => [work.id, work]));
      out.push(`Empreiteiros em mais de uma obra (${shownCompanies.length} de ${companies.length}; PPC das semanas apuradas do período):`);
      for (const row of shownCompanies) {
        const total = `${row.total.percent !== undefined ? pct(row.total.percent) : '—'} (${int(row.total.fulfilled)} de ${int(row.total.planned)})`;
        const works = Object.entries(row.byWork)
          .map(([id, cell]) => `${byId.get(id)?.code || byId.get(id)?.name || id} ${cell.percent !== undefined ? pct(cell.percent) : '—'}`)
          .join(', ');
        out.push(`- ${row.name}: ${total}${compact ? '' : `; ${works}`}`);
      }
    } else out.push('Empreiteiros em mais de uma obra: nenhum no período.');
    out.push(
      `NCs da FVS no período (linhas levadas pelo painel "NCs da FVS" da planilha; sem Status conta só em programadas), somando as obras: ${fvsNcTallyText(data.totals.short.fvsNcs)}.`,
    );
    const hub = data.totals.hubLinks;
    if (!hub.works) out.push('Empreiteiros ligados ao Hub: sem a conta (migração 0074 não aplicada ou leitura indisponível).');
    else {
      const byWork = data.rows
        .flatMap(row =>
          row.hubLinks ? [`${row.work.code || row.work.name} ${int(row.hubLinks.linked)} de ${int(row.hubLinks.companies)}`] : [],
        )
        .join(', ');
      out.push(
        `Empreiteiros ligados ao Hub hoje (empresas do cadastro de equipes, sem mão de obra própria, ligadas ao empreiteiro do portal): ${int(hub.linked)} de ${int(hub.companies)} em ${plural(hub.works, 'obra', 'obras')}${compact ? '' : `; ${byWork}`}.`,
      );
    }
  }

  if (shown.includes('terminalidade') && data.responsibles.rows.length) {
    out.push('');
    out.push('Responsáveis terceiros com mais pendências em aberto, somando as obras:');
    for (const row of data.responsibles.rows.slice(0, compact ? SHORT_LISTS : undefined))
      out.push(
        `- ${row.label}: ${int(row.total)}${compact ? '' : ` (${row.byWork.map(cell => `${cell.work.code || cell.work.name} ${int(cell.count)}`).join(', ')})`}`,
      );
  }

  if (shown.includes('seguranca') && data.safetyTypes.rows.length) {
    out.push('');
    out.push('Tipos com mais apontamentos no período, somando as obras:');
    for (const row of data.safetyTypes.rows.slice(0, compact ? SHORT_LISTS : SAFETY_TYPES_SHOWN))
      out.push(
        `- ${row.label}: ${int(row.total)}${compact ? '' : ` (${row.byWork.map(cell => `${cell.work.code || cell.work.name} ${int(cell.count)}`).join(', ')})`}`,
      );
  }

  if (shown.includes('produtividade') && data.services.rows.length) {
    const byId = new Map(data.services.works.map(work => [work.id, work]));
    out.push('');
    out.push('Serviços medidos em mais de uma obra (produção por homem-dia no período; mesmo nome e mesma unidade):');
    for (const row of data.services.rows.slice(0, compact ? SHORT_LISTS : undefined)) {
      const works = Object.entries(row.byWork)
        .map(([id, cell]) => `${byId.get(id)?.code || byId.get(id)?.name || id} ${rate(cell.perManDay)}`)
        .join(', ');
      out.push(`- ${row.name} (${row.unit}/Hd): ${rate(row.perManDay)} somando as obras${compact ? '' : `; ${works}`}`);
    }
  }

  listsText(data, shown, compact, out);

  const tags = data.totals.restrictions.byTag ?? [];
  if (shown.includes('restricoes') && tags.length) {
    out.push('');
    out.push(
      // 09/12/2026 (central de compras, regra 12): EQP entrou nas etiquetas; a lista vem de PENDING_TAGS, na ordem do quadro.
      `Cards em aberto por etiqueta no Quadro de Restrições, somando as obras (MAT = material, EQP = equipamento comprado ou locado, MO = mão de obra, SST = segurança do trabalho; Sem etiqueta = card anterior à etiqueta obrigatória)${compact ? '' : '; por obra, vencidos / abertos'}:`,
    );
    for (const row of tags)
      out.push(
        `- ${row.label}: ${int(row.open)} em aberto, ${plural(row.overdue, 'vencido', 'vencidos')}${
          compact || !row.byWork.length
            ? ''
            : ` (${row.byWork.map(cell => `${cell.work.code || cell.work.name} ${int(cell.overdue)}/${int(cell.open)}`).join(', ')})`
        }`,
      );
  }

  if (shown.includes('restricoes') && data.cardOwners.rows.length) {
    out.push('');
    out.push('Responsáveis com mais cards vencidos no Quadro de Restrições, somando as obras:');
    for (const row of data.cardOwners.rows.slice(0, compact ? SHORT_LISTS : undefined))
      out.push(
        `- ${row.name}: ${int(row.overdue)} vencidos de ${int(row.open)} em aberto${
          compact ? '' : ` (${row.byWork.map(cell => `${cell.work.code || cell.work.name} ${int(cell.overdue)}`).join(', ')})`
        }`,
      );
  }
  return out.join('\n');
}

const TONE_WORD = { good: 'em dia', warn: 'atenção', bad: 'crítico', neutral: 'sem faixa' } as const;
const toneWord = (tone: keyof typeof TONE_WORD) => TONE_WORD[tone];

/** As listas somando as obras (01/12/2026): as primeiras linhas de cada uma e quantas existem. */
function listsText(data: PortfolioData, shown: readonly PortfolioModule[], compact: boolean, out: string[]) {
  const limit = compact ? LIST_SHORT : LIST_FULL;
  const head = (title: string, shownCount: number, totalCount: number) =>
    `${title} (${shownCount < totalCount ? `${shownCount} de ${totalCount}` : `${totalCount}`}):`;
  const codesOf = (works: readonly PortfolioWork[]) => works.map(work => work.code || work.name).join(', ');
  if (shown.includes('histograma')) {
    for (const [title, rank] of [
      ['Empresas do histograma somando as obras, por homens-dia', data.crewCompanies],
      ['Funções do histograma somando as obras, por homens-dia', data.crewRoles],
    ] as const) {
      if (!rank?.rows.length) continue;
      const rows = rank.rows.slice(0, limit);
      out.push('');
      out.push(head(title, rows.length, rank.rows.length));
      for (const row of rows)
        out.push(
          `- ${row.name}${title.startsWith('Empresas') ? (row.own ? ' (própria)' : ' (empreiteiro)') : ''}: ${int(row.manDays)} Hd, média de ${rate(
            row.averagePresent,
          )} por dia somando as obras, maior pico ${int(row.peak)} em ${row.peakWork.code || row.peakWork.name}${compact ? '' : `; obras ${codesOf(row.byWork.map(cell => cell.work))}`}`,
        );
    }
  }
  if (shown.includes('controle-custos') && data.costControl?.works) {
    out.push('');
    out.push(`Controle de custos (2.1) somando as obras, na última foto de cada uma: ${costControlPortfolioText(data.costControl)}.`);
  }
  if (shown.includes('presenca') && data.presence?.works) {
    out.push('');
    out.push(`Lista de presença somando as obras: ${presencePortfolioText(data.presence)}.`);
  }
  if (shown.includes('produtividade')) {
    const services = data.serviceList?.rows ?? [];
    if (services.length) {
      const rows = [...services].sort((a, b) => b.manDays - a.manDays).slice(0, limit);
      out.push('');
      out.push(head('Serviços medidos em todas as obras, os com mais homens-dia', rows.length, services.length));
      for (const row of rows)
        out.push(
          `- ${row.name} (${row.unit}) em ${row.work.code || row.work.name}: ${rate(row.perManDay)} ${row.unit}/Hd, ${rate(row.quantity)} ${row.unit} em ${int(row.manDays)} Hd${
            compact ? '' : `; melhor ${rate(row.best)}, pior ${rate(row.worst)}, ${int(row.measured)} medidos`
          }`,
        );
    }
    const contractors = data.contractors?.rows ?? [];
    if (contractors.length) {
      const rows = contractors.slice(0, limit);
      out.push('');
      out.push(head('Empreiteiros da produtividade somando as obras, por homens-dia', rows.length, contractors.length));
      for (const row of rows)
        out.push(
          `- ${row.name || 'sem empreiteiro informado'}: ${int(row.manDays)} Hd, ${int(row.entries)} lançamentos (${int(row.measured)} medidos), ${int(row.services)} serviços${
            compact ? '' : `; obras ${codesOf(row.byWork.map(cell => cell.work))}`
          }`,
        );
    }
    const unmeasured = data.unmeasured?.rows ?? [];
    if (unmeasured.length) {
      const rows = unmeasured.slice(0, limit);
      out.push('');
      out.push(head('Serviços a medir, por homens-dia', rows.length, unmeasured.length));
      for (const row of rows)
        out.push(`- ${row.name} em ${row.work.code || row.work.name}: ${int(row.entries)} lançamentos, ${int(row.manDays)} Hd`);
    }
  }
  if (shown.includes('diario') && data.totals.daily?.works) {
    const t = data.totals.daily;
    out.push('');
    out.push(
      `Diário de Obra somando as obras: ${plural(t.reports, 'diário', 'diários')} (${int(t.sent)} enviados, ${int(t.drafts)} rascunhos, ${int(t.failed)} recusados pelo Sienge), dias com diário ${coverageText(t)}; clima ${DAILY_WEATHER_KEYS.map(
        key => `${DAILY_WEATHER_LABEL[key]} ${int(t.weather[key] ?? 0)}`,
      ).join(
        ', ',
      )}; chuva ${rate(t.rainfall)} mm; turnos ${DAILY_SHIFT_KEYS.map(key => `${DAILY_SHIFT_LABEL[key]} ${int(t.shifts[key] ?? 0)}`).join(', ')}; atividades ${int(
        t.tasks,
      )} (${int(t.tasksFromPlan)} do curto prazo); ocorrências ${int(t.events)}; equipamentos ${DAILY_EQUIPMENT_STATUS.map(
        key => `${DAILY_EQUIPMENT_STATUS_LABEL[key]} ${int(t.equipment[key] ?? 0)}`,
      ).join(', ')}; fotos ${int(t.photos)} (${int(t.photosPending)} pendentes no Sienge).`,
    );
    const { known, without } = t.responsibles;
    if (known)
      out.push(
        without.length
          ? `Obras ligadas ao Sienge sem responsável pelo ${DAILY_REMINDER_TIMES} do diário (${without.length}): ${without.map(work => work.code || work.name).join(', ')}.`
          : `Toda obra ligada ao Sienge tem responsável pelo ${DAILY_REMINDER_TIMES} do diário.`,
      );
    const crew = t.crew;
    if (crew?.works) {
      const unlinked = crew.unlinkedKnown
        ? `; empresas sem ligação com o Sienge hoje ${int(crew.unlinked)}${crew.unlinked ? ` em ${plural(crew.unlinkedWorks, 'obra', 'obras')}` : ''}`
        : '';
      out.push(
        `Mão de obra no Sienge somando as obras (pessoas·dia ${CREW_SCOPE}, ${plural(crew.reports, 'diário', 'diários')} em ${plural(crew.works, 'obra', 'obras')}): ${
          crew.reports ? crewSummaryText(crew) : 'nenhum diário enviado com a mão de obra no período'
        }${unlinked}.`,
      );
    }
    for (const [title, list] of [
      ['Ocorrências dos diários por tipo', (data.dailyEvents?.rows ?? []).map(row => `${row.label} ${int(row.total)}`)],
      [
        'Equipamentos dos diários por tipo (quantidade × dias)',
        (data.dailyEquipment?.rows ?? []).map(
          row => `${row.label} ${int(row.quantity)}${row.outOfOrder ? ` (${int(row.outOfOrder)} quebrados)` : ''}`,
        ),
      ],
      [
        'Empresas de fora do Sienge nos diários enviados (pessoas·dia)',
        (data.dailyCrew?.excluded ?? []).map(
          row => `${row.name} ${int(row.personDays)}${compact ? '' : ` (${codesOf(row.byWork.map(cell => cell.work))})`}`,
        ),
      ],
      [
        'Empresas no coringa do Sienge nos diários enviados (pessoas·dia)',
        (data.dailyCrew?.wildcard ?? []).map(
          row => `${row.name} ${int(row.personDays)}${compact ? '' : ` (${codesOf(row.byWork.map(cell => cell.work))})`}`,
        ),
      ],
    ] as const)
      if (list.length) out.push(`${head(title, Math.min(limit, list.length), list.length)} ${list.slice(0, limit).join('; ')}.`);
  }
}

/** O Dashboard geral em texto, no máximo `limit` caracteres (padrão `PORTFOLIO_TEXT_LIMIT`). */
export function portfolioText(data: PortfolioData & PortfolioTextExtras, limit = PORTFOLIO_TEXT_LIMIT): string {
  const full = compose(data, false);
  if (full.length <= limit) return full;
  const compact = compose(data, true);
  if (compact.length <= limit) return compact;
  // Ainda grande: tira obras do fim até caber (busca binária no número de obras).
  let low = 0;
  let high = data.rows.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (compose(data, true, middle).length <= limit) low = middle;
    else high = middle - 1;
  }
  const text = compose(data, true, low);
  return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;
}
