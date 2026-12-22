'use client';
import { useId, useState, type ReactNode } from 'react';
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
import { durationGap, durationGapText, lobDurationsText } from '@/domain/lob-agent-summary';
import { formatMoney, IDP_CURRENT_HINT, IDP_CURRENT_LABEL, idpTone } from '@/domain/lob-performance';
import type { LobMilestoneSummary } from '@/domain/lob-milestone-report';
import { PENDING_TAG_NAMES } from '@/domain/pending-board';
import { SAFETY_CONSEQUENCES } from '@/domain/safety';
import { checklistFillPath, formatDate, workPath } from '@/shared/format';
import { CHART } from '@/shared/palette';
import { NONE } from '@/modules/seguranca/safety-view';
import { HBars, StackBar } from '../charts';
import { LobNextMilestones, milestoneCountsText } from './lob-milestones';
import { dayMonth, pct, plural, signedDays, type Tone } from '../model';
import { SAFETY_CONSEQUENCE_COLORS } from '../portfolio/portfolio-charts';
import type { PortfolioSafety } from '../portfolio/types';
import {
  blockDurations,
  coverageLabel,
  coverageTone,
  coverageValue,
  CREW_SCOPE,
  crewLabel,
  crewShareLabel,
  crewSummaryText,
  crewTone,
  DAILY_REMINDER_TIMES,
  dailyResponsiblesText,
  dailyWithoutResponsible,
  idpCurrentView,
  idpView,
  lobStatusText,
  missingText,
  oneDecimal,
  rainLabel,
  shareLabel,
  weatherTotal,
  weightingText,
  type BalancePanelData,
  type FlowItem,
  type FlowPiece,
} from './extras-summary';
import type {
  ChecklistBlock,
  CostBlock,
  DailyBlock,
  DailyCrewBlock,
  DailyResponsiblesBlock,
  HeadcountBlock,
  HeadcountRankItem,
  LobBlock,
  ProductionBlock,
  RestrictionsBlock,
  WorkdayCoverage,
} from './types';

/** Os seis quadros de 12/11/2026 na aba 0 (modelo "Dashboards completos e resumo semanal", regras 3 a 8), nas
 * duas saídas, como os quadros de 04/11: `screen` é o corpo do módulo na tela; `paper` é um painel só, que o
 * PDF põe nas folhas "Linha de Balanço e Quadro de Restrições" e "Controles de obra e SST". Os blocos chegam
 * calculados de `GET /api/dashboard/extras` (a legalização, do planejamento já carregado); aqui só se desenha.
 * Estes quadros não seguem o recorte de empreiteiro nem de pavimento, e cada um diz isso quando há recorte.
 *
 * 01/12/2026 (premissa do usuário: todo dado que existe aparece, nada de histograma e produtividade ficava de
 * fora no Dashboard geral, e a aba 0 tem os mesmos quadros): o histograma ganha as tabelas de TODAS as empresas e
 * funções e as observações; a produtividade, TODOS os serviços medidos (com melhor e pior lançamento), os homens-dia
 * de profissionais e ajudantes, os empreiteiros, os serviços a medir e as observações; e entra o quadro 3.4,
 * Diário de Obra (`DailyPanel`). Na tela as listas mostram 5 itens e "Ver todas (N)"; no PDF os quadros do
 * histograma e da produtividade continuam do tamanho de antes, o diário tem folha própria e as listas inteiras
 * saem nas folhas "Listas completas" (`controlDetailItems` + `DetailColumn`, quebradas por `flowColumns`).
 *
 * 03/12/2026: os pedaços comuns (`Frame`, `Block`, `Mini`, `Grid`, `ScreenTable`…) passam a ser exportados para o
 * quadro da lista de presença, que fica em `presence-panels.tsx`. */

export interface ExtrasPanelContext {
  /** "no mês", "na semana". */
  periodIn: string;
  /** "do mês", "da semana". */
  periodOf: string;
  /** Sábado final do período, AAAA-MM-DD. */
  end: string;
  /** Há recorte de empreiteiro ou de pavimento ativo (que estes quadros não seguem). */
  filtered: boolean;
}
export type Variant = 'screen' | 'paper';

const toneText = (tone?: Tone) => (tone === 'good' ? 't-good' : tone === 'warn' ? 't-warn' : tone === 'bad' ? 't-bad' : '');

export function Mini({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: Tone }) {
  return (
    <div>
      <div className="l">{label}</div>
      <div className={`v ${toneText(tone)}`}>{value}</div>
      {hint !== undefined && <div className="h">{hint}</div>}
    </div>
  );
}

const NO_FILTER_NOTE = 'Este quadro mostra a obra inteira: não segue o recorte de empreiteiro nem de pavimento.';
function NoFilterNote({ ctx }: { ctx: ExtrasPanelContext }) {
  if (!ctx.filtered) return null;
  return (
    <p className="dsh-legend" style={{ gridColumn: '1 / -1' }}>
      <span>{NO_FILTER_NOTE}</span>
    </p>
  );
}

const COLUMNS_CLASS = { 2: 'dsh-cols-21', 3: 'dsh-cols-3', wide: 'dsh-cols-2' } as const;
type Columns = keyof typeof COLUMNS_CLASS;

/** Corpo comum: na tela, colunas de blocos; no papel, um painel com título, descrição e os mesmos blocos.
 * `more` (01/12/2026) é uma segunda faixa de blocos na tela, abaixo da primeira (as tabelas completas); no papel
 * ela entra no mesmo painel, em `paperColumns` colunas quando dado. `extra` (14/12/2026, a mão de obra no Sienge do
 * Diário de Obra) é uma terceira faixa na tela, em `extraColumns`; no papel entra no mesmo painel, depois de `more`. */
export function Frame({
  variant,
  title,
  desc,
  columns = 2,
  more,
  moreColumns = 2,
  extra,
  extraColumns = 3,
  paperColumns,
  ctx,
  children,
}: {
  variant: Variant;
  title: string;
  desc: string;
  columns?: Columns;
  more?: ReactNode;
  moreColumns?: Columns;
  extra?: ReactNode;
  extraColumns?: Columns;
  paperColumns?: number;
  ctx: ExtrasPanelContext;
  children: ReactNode;
}) {
  if (variant === 'paper')
    return (
      <div className="dsh-panel dsh-xp">
        <h3>{title}</h3>
        <p className="dsh-desc">
          {desc}
          {ctx.filtered ? ` ${NO_FILTER_NOTE}` : ''}
        </p>
        <div className="dsh-xp-b" style={paperColumns ? { gridTemplateColumns: `repeat(${paperColumns}, minmax(0, 1fr))` } : undefined}>
          {children}
          {more}
          {extra}
        </div>
      </div>
    );
  return (
    <>
      <div className={`dsh-mod-b ${COLUMNS_CLASS[columns]}`}>
        {children}
        <NoFilterNote ctx={ctx} />
      </div>
      {more && <div className={`dsh-mod-b ${COLUMNS_CLASS[moreColumns]}`}>{more}</div>}
      {extra && <div className={`dsh-mod-b ${COLUMNS_CLASS[extraColumns]}`}>{extra}</div>}
    </>
  );
}

export function Block({ title, desc, children }: { title: string; desc?: string; children: ReactNode }) {
  return (
    <div className="dsh-blk">
      <h5>{title}</h5>
      {desc && <p className="dsh-d">{desc}</p>}
      {children}
    </div>
  );
}

export function CoverageMini({ coverage, label = 'Dias lançados' }: { coverage: WorkdayCoverage; label?: string }) {
  const tone = coverageTone(coverage);
  return (
    <Mini
      label={label}
      value={
        <>
          {coverageValue(coverage)} <span className={`dsh-tag ${tone}`}>{coverageLabel(coverage)}</span>
        </>
      }
      hint="dias úteis"
    />
  );
}
export function MissingDays({ coverage, what }: { coverage: WorkdayCoverage; what: string }) {
  const text = missingText(coverage, 6);
  if (!text) return null;
  const tone = coverageTone(coverage);
  return (
    <p className={`dsh-callout${tone === 'bad' ? ' alert' : tone === 'warn' ? ' warn' : ''}`}>
      Sem {what}: {text}.
    </p>
  );
}

// ─── Tabelas e listas que se abrem (01/12/2026) ─────────────────────────────────────────────────────
/** Itens que a tela mostra antes de "Ver todas (N)". */
export const SCREEN_ROWS = 5;
/** Ocorrências e equipamentos por tipo na folha do diário; passando disso, a lista inteira vai para "Listas
 * completas". Oito é o que cabe na folha, medido no Chromium em A4 com a nota de recorte e sete dias faltando. */
export const DAILY_PAPER_ROWS = 8;
/** Empresas de fora e no coringa na folha do diário (14/12/2026), numa tabela só: o bloco divide a segunda fileira da
 * folha com as ocorrências e os equipamentos e, com os quatro cartões, não pode passar da altura deles. Passando
 * disso, as duas listas inteiras vão para "Listas completas". */
export const CREW_PAPER_ROWS = 4;

export type CellKind = 'txt' | 'num' | 'plain' | 'muted';
const CELL_CLASS: Record<CellKind, string> = { txt: 'txt', num: 'num', plain: 'num plain', muted: 'muted' };
export interface GridColumn {
  label: string;
  width: string;
  kind: CellKind;
}
/** Uma tabela pronta para a tela e para o papel: as células já formatadas, a primeira é o nome. */
export interface GridTable {
  /** Nome da tabela para leitor de tela. */
  label: string;
  columns: GridColumn[];
  rows: { key: string; cells: ReactNode[]; title?: string }[];
}

/** A tabela em grade de `styles.ts` (`.dsh-grid`), com os papéis de tabela para leitor de tela. */
export function Grid({ table, rows = table.rows }: { table: GridTable; rows?: readonly GridTable['rows'][number][] }) {
  const template = table.columns.map(column => column.width).join(' ');
  return (
    <div className="dsh-grid" role="table" aria-label={table.label}>
      <div className="thd" role="row" style={{ gridTemplateColumns: template }}>
        {table.columns.map(column => (
          <span key={column.label} role="columnheader" className={column.kind === 'num' || column.kind === 'plain' ? 'num' : undefined}>
            {column.label}
          </span>
        ))}
      </div>
      {rows.map(row => (
        <div key={row.key} role="row" style={{ gridTemplateColumns: template }}>
          {row.cells.map((cell, index) => (
            <span
              key={table.columns[index]?.label ?? index}
              role="cell"
              className={CELL_CLASS[table.columns[index]?.kind ?? 'plain']}
              title={index === 0 ? row.title : undefined}
            >
              {cell}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Na tela, os 5 primeiros itens e o botão "Ver todas (N)", que abre a lista inteira ali mesmo. */
function Expandable<T>({
  items,
  gender,
  children,
}: {
  items: readonly T[];
  /** Concorda o botão: "Ver todas" (empresas, funções, ocorrências) ou "Ver todos" (serviços, empreiteiros). */
  gender: 'f' | 'm';
  children: (shown: readonly T[]) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const extra = items.length > SCREEN_ROWS;
  const shown = open || !extra ? items : items.slice(0, SCREEN_ROWS);
  return (
    <>
      <div id={id}>{children(shown)}</div>
      {extra && (
        <button type="button" className="dsh-more" aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}>
          {open
            ? `Ver só ${gender === 'f' ? 'as' : 'os'} ${SCREEN_ROWS} ${gender === 'f' ? 'primeiras' : 'primeiros'}`
            : `Ver ${gender === 'f' ? 'todas' : 'todos'} (${items.length})`}
        </button>
      )}
    </>
  );
}

export const NAME = (label: string): GridColumn => ({ label, width: 'minmax(0, 1fr)', kind: 'txt' });

/** Empresas ou funções do histograma (3.2): homens-dia, dias presentes, média nos dias presentes e pico. */
function rankTable(label: string, first: string, items: readonly HeadcountRankItem[], withOwn: boolean): GridTable {
  return {
    label,
    columns: [
      NAME(first),
      ...(withOwn ? [{ label: 'Tipo', width: '72px', kind: 'muted' as const }] : []),
      { label: 'H-dia', width: '48px', kind: 'num' },
      { label: 'Dias', width: '36px', kind: 'plain' },
      { label: 'Média', width: '42px', kind: 'plain' },
      { label: 'Pico', width: '36px', kind: 'plain' },
    ],
    rows: items.map((item, index) => ({
      key: `${item.name}-${index}`,
      title: item.name,
      cells: [
        item.name,
        ...(withOwn ? [item.own ? 'próprio' : 'empreiteiro'] : []),
        oneDecimal(item.manDays),
        item.daysPresent,
        oneDecimal(item.averagePresent),
        item.peak,
      ],
    })),
  };
}
export const companiesTable = (data: HeadcountBlock) => rankTable('Empresas do histograma', 'Empresa', data.companies, true);
export const rolesTable = (data: HeadcountBlock) => rankTable('Funções do histograma', 'Função', data.roles, false);

/** Serviços medidos da produtividade (3.3): quantidade, lançamentos medidos, homens-dia, produção por homem-dia e
 * o melhor e o pior lançamento, na unidade do serviço. */
export function servicesTable(data: ProductionBlock): GridTable {
  return {
    label: 'Serviços medidos',
    columns: [
      NAME('Serviço'),
      { label: 'Quant.', width: '66px', kind: 'plain' },
      { label: 'Lanç.', width: '38px', kind: 'plain' },
      { label: 'H-dia', width: '42px', kind: 'plain' },
      { label: 'Por H-dia', width: '76px', kind: 'num' },
      { label: 'Melhor', width: '44px', kind: 'plain' },
      { label: 'Pior', width: '40px', kind: 'plain' },
    ],
    rows: data.services.map(service => ({
      key: `${service.key}|${service.unit}`,
      title: service.name,
      cells: [
        service.name,
        `${oneDecimal(service.quantity)} ${service.unit}`.trim(),
        service.measured,
        oneDecimal(service.manDays),
        `${oneDecimal(service.perManDay)} ${service.unit}/Hd`,
        oneDecimal(service.best),
        oneDecimal(service.worst),
      ],
    })),
  };
}
export function contractorsTable(data: ProductionBlock): GridTable {
  return {
    label: 'Empreiteiros da produtividade',
    columns: [
      NAME('Empreiteiro'),
      { label: 'Lanç.', width: '40px', kind: 'plain' },
      { label: 'Medidos', width: '52px', kind: 'plain' },
      { label: 'H-dia', width: '44px', kind: 'num' },
      { label: 'Serviços', width: '52px', kind: 'plain' },
    ],
    rows: data.contractors.map(row => ({
      key: row.key,
      title: row.name,
      cells: [row.name, row.entries, row.measured, oneDecimal(row.manDays), row.services],
    })),
  };
}
export function unmeasuredTable(data: ProductionBlock): GridTable {
  return {
    label: 'Serviços a medir',
    columns: [NAME('Serviço'), { label: 'Lanç.', width: '44px', kind: 'plain' }, { label: 'H-dia', width: '44px', kind: 'num' }],
    rows: data.unmeasured.map(row => ({ key: row.key, title: row.name, cells: [row.name, row.entries, oneDecimal(row.manDays)] })),
  };
}
export function eventsTable(data: DailyBlock): GridTable {
  return {
    label: 'Ocorrências por tipo',
    columns: [NAME('Tipo de ocorrência'), { label: 'Ocorrências', width: '76px', kind: 'num' }],
    rows: data.eventTypes.map((row, index) => ({ key: `${row.label}-${index}`, title: row.label, cells: [row.label, row.count] })),
  };
}
export function equipmentTable(data: DailyBlock): GridTable {
  return {
    label: 'Equipamentos por tipo',
    columns: [
      NAME('Equipamento'),
      { label: 'Qtd × dias', width: '68px', kind: 'num' },
      { label: 'Quebrados', width: '64px', kind: 'plain' },
    ],
    rows: data.equipmentTypes.map((row, index) => ({
      key: `${row.label}-${index}`,
      title: row.label,
      cells: [row.label, row.quantity, row.outOfOrder ? <span className="t-bad">{row.outOfOrder}</span> : 0],
    })),
  };
}

/** Mão de obra no Sienge (14/12/2026): as empresas que ficaram de fora ou que foram no coringa, por pessoas·dia. */
export function crewCompaniesTable(crew: DailyCrewBlock, kind: 'excluded' | 'wildcard'): GridTable {
  const list = kind === 'excluded' ? crew.excludedCompanies : crew.wildcardCompanies;
  return {
    label: kind === 'excluded' ? 'Empresas de fora do Sienge' : 'Empresas no coringa do Sienge',
    columns: [NAME('Empresa'), { label: 'Pessoas·dia', width: '78px', kind: 'num' }],
    rows: list.map((row, index) => ({ key: `${row.name}-${index}`, title: row.name, cells: [row.name, row.personDays] })),
  };
}
/** No papel, as duas listas numa tabela só, as de fora primeiro. */
function crewPaperTable(crew: DailyCrewBlock): GridTable {
  const rows = [
    ...crew.excludedCompanies.map(row => ({ ...row, how: <span className="t-bad">de fora</span> })),
    ...crew.wildcardCompanies.map(row => ({ ...row, how: 'coringa' })),
  ];
  return {
    label: 'Empresas de fora e no coringa do Sienge',
    columns: [NAME('Empresa'), { label: 'Como', width: '52px', kind: 'muted' }, { label: 'Pessoas·dia', width: '70px', kind: 'num' }],
    rows: rows.map((row, index) => ({ key: `${row.name}-${index}`, title: row.name, cells: [row.name, row.how, row.personDays] })),
  };
}

/** Tabela completa na tela: 5 linhas e "Ver todas (N)". */
export function ScreenTable({ table, gender }: { table: GridTable; gender: 'f' | 'm' }) {
  return (
    <Expandable items={table.rows} gender={gender}>
      {rows => <Grid table={table} rows={rows} />}
    </Expandable>
  );
}

// ─── 1.1 · Linha de Balanço e legalização ───────────────────────────────────────────────────────────
/** As durações da linha de base e do planejamento (02/12/2026, os cartões que trocaram "Serviços" e "Locais" na aba
 * 1.1). Na tela, dois cartões como os da aba; no papel, uma linha: a folha "Linha de Balanço, Custo e Quadro de
 * Restrições" tem altura fixa e o quadro divide a altura com o Custo, então mais uma fileira de cartões passaria
 * do painel. Aparecem com ou sem IDP (a duração não depende de medição). No papel a linha toma o lugar da legenda
 * "O IDP só muda quando…" (medido no Chromium em A4: as duas juntas passavam 18 px do painel); a descrição do quadro
 * já diz que vale a última medição fechada até a data. */
const hasDurations = (lob: LobBlock) => !!lob.planDuration || !!lob.baselineDuration;
function LobDurationLine({ lob, paper }: { lob: LobBlock; paper: boolean }) {
  if (!hasDurations(lob)) return null;
  const durations = blockDurations(lob);
  const { plan, baseline } = durations;
  if (paper)
    return (
      <p className="dsh-legend">
        <span>{lobDurationsText(durations)}.</span>
      </p>
    );
  const gap = durationGap(durations);
  const span = (d: { start: string; finish: string }) => `${formatDate(d.start)} a ${formatDate(d.finish)}`;
  return (
    <div className="dsh-mini" style={{ marginTop: 8 }}>
      <Mini
        label="Duração da linha de base"
        value={baseline ? formatMonths(baseline.months) : '—'}
        hint={baseline ? `“${baseline.name}” · ${span(baseline)}` : 'sem linha de base manual'}
      />
      <Mini
        label="Duração do planejamento"
        value={plan ? formatMonths(plan.months) : '—'}
        hint={
          plan ? `${gap === undefined ? '' : `${durationGapText(gap)}${gap === 0 ? '' : ' vs linha de base'} · `}${span(plan)}` : undefined
        }
      />
    </div>
  );
}

/** IDP sobre o previsto (12/12/2026): o quarto cartão, junto do IDP (desde 22/12/2026 só há IDP com linha de base manual). É
 * secundário: o número sai menor e sem a cor da faixa (a etiqueta diz a faixa), e o cartão não pinta o quadro. No papel
 * o `.dsh-mini` tem duas colunas, então o cartão ocupa a vaga ao lado de "Medição", na fileira que já existe; a dica
 * curta ("previsto 52%") cabe numa linha para o cartão não passar da altura do de "Medição" e o quadro não crescer na
 * folha de altura fixa. Na tela a dica diz o real × previsto, e a legenda explica o índice. */
function IdpCurrentMini({ lob, paper }: { lob: LobBlock; paper: boolean }) {
  const view = idpCurrentView(lob);
  if (!view) return null;
  return (
    <Mini
      label={IDP_CURRENT_LABEL}
      value={
        <>
          <span style={{ fontSize: '0.8em', color: '#2f4a61' }}>{view.value}</span>{' '}
          <span className={`dsh-tag ${view.tone}`}>{view.label}</span>
        </>
      }
      hint={paper ? `previsto ${pct(view.current)}` : `real × previsto ${pct(lob.real ?? 0)} × ${pct(view.current)}`}
    />
  );
}

/** Os próximos marcos da Linha de Balanço (16/12/2026, pedido da Giovanna, regra 20 do modelo), no quadro da aba 0: na
 * tela, uma faixa abaixo do IDP e da legalização; no papel, o quadro `LobMilestonesPanel`, numa folha própria do PDF,
 * porque a folha da Linha de Balanço, do Custo e do Quadro de Restrições tem altura fixa e já está cheia. */
function LobMilestonesBlock({ summary, ctx }: { summary: LobMilestoneSummary; ctx: ExtrasPanelContext }) {
  return (
    <Block
      title="Linha de Balanço: próximos marcos"
      desc={`${milestoneCountsText(summary)} em ${dayMonth(ctx.end)}. Os em aberto, do mais cedo; marco não pesa no avanço nem no IDP.`}
    >
      <LobNextMilestones summary={summary} periodIn={ctx.periodIn} />
    </Block>
  );
}

/** O quadro dos marcos no PDF da aba 0 (16/12/2026), só na obra com marco: o mesmo conteúdo da faixa da tela. */
export function LobMilestonesPanel({ lob, ctx }: { lob: LobBlock; ctx: ExtrasPanelContext }) {
  if (!lob.milestones) return null;
  return (
    <Frame
      variant="paper"
      title="Aba 1.1 · Próximos marcos da Linha de Balanço"
      desc={`Marcos em aberto em ${dayMonth(ctx.end)}, do mais cedo, com o prazo e a situação, e os cumpridos ${ctx.periodIn}. Marco não pesa no avanço, no IDP nem na Curva S.`}
      ctx={ctx}
    >
      <LobMilestonesBlock summary={lob.milestones} ctx={ctx} />
    </Frame>
  );
}

export function BalancePanel({ data, variant, ctx }: { data: BalancePanelData; variant: Variant; ctx: ExtrasPanelContext }) {
  const { lob, legalization } = data;
  const idp = lob ? idpView(lob) : undefined;
  const second = lob ? idpCurrentView(lob) : undefined;
  const refDay = dayMonth(ctx.end);
  return (
    <Frame
      variant={variant}
      title="Aba 1.1 · Linha de Balanço e legalização"
      desc={`IDP da última medição fechada até ${refDay} e o Gantt de legalização na mesma data. Sem valores em reais.`}
      more={variant === 'screen' && lob?.milestones ? <LobMilestonesBlock summary={lob.milestones} ctx={ctx} /> : undefined}
      moreColumns="wide"
      ctx={ctx}
    >
      <Block
        title="Linha de Balanço: IDP e duração"
        desc="Índice de desempenho de prazo: avanço real ÷ planejado na data da medição. 1,00 ou mais está em dia; de 0,90 a 0,99, atenção."
      >
        {!lob ? (
          <p className="dsh-empty">Sem Linha de Balanço nesta obra, ou módulo indisponível.</p>
        ) : !idp ? (
          <>
            <p className="dsh-empty">{lobStatusText(lob)}</p>
            <LobDurationLine lob={lob} paper={variant === 'paper'} />
          </>
        ) : (
          <>
            <div className="dsh-mini">
              <Mini
                label="IDP"
                value={
                  <>
                    {idp.value} <span className={`dsh-tag ${idp.tone}`}>{idp.label}</span>
                  </>
                }
                tone={idp.tone === 'good' ? undefined : idp.tone}
                hint={weightingText(lob)}
              />
              <Mini
                label="Real × planejado"
                value={`${pct(lob.real ?? 0)} × ${pct(lob.planned ?? 0)}`}
                hint={lob.baselineName ? `linha de base ${lob.baselineName}` : undefined}
              />
              <Mini
                label="Medição"
                value={lob.measurementNumber !== undefined ? `nº ${lob.measurementNumber}` : '—'}
                hint={lob.measurementDate ? `fechada em ${formatDate(lob.measurementDate)}` : undefined}
              />
              <IdpCurrentMini lob={lob} paper={variant === 'paper'} />
            </div>
            <LobDurationLine lob={lob} paper={variant === 'paper'} />
            {(variant === 'screen' || !hasDurations(lob)) && (
              <p className="dsh-legend">
                <span>O IDP só muda quando uma medição é fechada; medição depois de {refDay} não entra.</span>
                {variant === 'screen' && second && (
                  <span>
                    {IDP_CURRENT_LABEL}: {IDP_CURRENT_HINT}; o IDP principal continua sendo o da linha de base.
                  </span>
                )}
              </p>
            )}
          </>
        )}
      </Block>
      <Block title="Gantt de legalização" desc={`Marcos e tarefas do cronograma de legalização em ${refDay}.`}>
        {!legalization ? (
          <p className="dsh-empty">Sem Gantt de legalização nesta obra.</p>
        ) : (
          <>
            <div className="dsh-mini">
              <Mini
                label="Marcos concluídos"
                value={`${legalization.milestones.done}/${legalization.milestones.total}`}
                hint={`${legalization.tasks.done} de ${plural(legalization.tasks.total, 'tarefa', 'tarefas')} concluídas`}
              />
              <Mini
                label="Tarefas atrasadas"
                value={legalization.late}
                tone={legalization.late > 0 ? 'bad' : undefined}
                hint={`término previsto antes de ${refDay} e menos de 100%`}
              />
              <Mini
                label="Entrega prevista"
                value={legalization.forecast ? formatDate(legalization.forecast) : '—'}
                tone={legalization.lateDays > 0 ? 'bad' : undefined}
                hint={
                  legalization.deliveryDate
                    ? `contratual ${formatDate(legalization.deliveryDate)} · ${
                        legalization.lateDays > 0
                          ? `${plural(legalization.lateDays, 'dia útil', 'dias úteis')} de atraso`
                          : legalization.lateDays < 0
                            ? `${plural(-legalization.lateDays, 'dia útil', 'dias úteis')} de folga`
                            : 'no prazo'
                      }`
                    : 'sem data contratual'
                }
              />
            </div>
            <p className="dsh-legend">
              <span>
                {legalization.next
                  ? `Próximo marco: ${legalization.next.name}, ${formatDate(legalization.next.date)}.`
                  : 'Nenhum marco de legalização por vir.'}
              </span>
            </p>
          </>
        )}
      </Block>
    </Frame>
  );
}

// ─── 1.1 · Custo ────────────────────────────────────────────────────────────────────────────────────
/** "+R$ 1.234,00", "−R$ 980,50": o desvio do valor agregado, com o sinal escrito. */
const signedMoney = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${formatMoney(Math.abs(value))}`;

/** O quadro "Custo" (01/12/2026, pedido "prazo, custo, qualidade e SST"): o orçamento carregado na visão Custos
 * da aba 1.1, quanto dele já está apropriado aos pacotes da Linha de Balanço e o valor agregado na última medição
 * fechada até o fim do período. Os reais seguem a regra da visão Custos: o papel Consulta não os recebe (`money`
 * ausente) e vê só os percentuais e as contagens. O desvio leva a cor do IDP (agregado ÷ planejado: 1,00 ou mais
 * em dia, de 0,90 a 0,99 atenção).
 *
 * Em 01/12/2026 nenhuma obra tinha custo apropriado a pacote (o orçamento do Sienge todo em itens sem pacote, peso
 * por duração): o quadro mostra o orçamento carregado e o % apropriado, e diz por que ainda não há valor agregado. */
export function CostPanel({ data, variant, ctx }: { data: CostBlock; variant: Variant; ctx: ExtrasPanelContext }) {
  const paper = variant === 'paper';
  const refDay = dayMonth(ctx.end);
  const measured = data.real !== undefined && data.planned !== undefined;
  const { money } = data;
  const loaded = money ? money.budget + money.unassigned : 0;
  const assignedShare = money && loaded > 0 ? money.budget / loaded : undefined;
  const earnedReady = money?.earned !== undefined && money.plannedValue !== undefined;
  const deviation = earnedReady ? (money.earned ?? 0) - (money.plannedValue ?? 0) : undefined;
  const deviationTone: Tone | undefined = earnedReady && money.plannedValue ? idpTone((money.earned ?? 0) / money.plannedValue) : undefined;
  // Por que ainda não há valor agregado, na ordem em que se resolve: apropriar o orçamento, salvar uma linha de base,
  // fechar uma medição. Desde 22/12/2026 (regra do usuário) o peso é o custo com qualquer pacote com orçamento: a duração
  // só fica com o orçamento somando zero, e o planejado (e o IDP) só sai contra a linha de base.
  const noBaseline = data.status === 'no-baseline';
  const whyNoEarned =
    data.servicesWithCost === 0
      ? 'O valor agregado aparece quando o orçamento for apropriado aos pacotes na visão Custos da aba 1.1.'
      : noBaseline
        ? 'Sem linha de base manual: o planejado e o valor agregado saem contra a linha de base salva na aba 1.1.'
        : data.weighting === 'duration'
          ? 'O orçamento apropriado aos pacotes soma zero: o peso segue a duração e não há valor agregado.'
          : !measured
            ? `O valor agregado aparece na primeira medição fechada (nenhuma até ${refDay}).`
            : '';
  const moneyTable: GridTable | undefined = money && {
    label: 'Custo em reais',
    columns: [NAME('Valor'), { label: 'R$', width: '128px', kind: 'num' }],
    rows: [
      { key: 'loaded', cells: ['Orçamento carregado', formatMoney(loaded)] },
      { key: 'budget', cells: ['Apropriado aos pacotes', formatMoney(money.budget)] },
      { key: 'unassigned', cells: ['Em itens sem pacote', formatMoney(money.unassigned)] },
      ...(earnedReady
        ? [
            { key: 'earned', cells: ['Valor agregado (apropriado × % real)', formatMoney(money.earned ?? 0)] },
            { key: 'planned', cells: ['Valor planejado (apropriado × % planejado)', formatMoney(money.plannedValue ?? 0)] },
            {
              key: 'deviation',
              cells: [
                'Desvio (agregado − planejado)',
                <span key="d" className={toneText(deviationTone)}>
                  {signedMoney(deviation ?? 0)}
                </span>,
              ],
            },
          ]
        : []),
    ],
  };
  return (
    <Frame
      variant={variant}
      title="Aba 1.1 · Custo"
      desc={`Orçamento da visão Custos, quanto dele está apropriado aos pacotes e o valor agregado na última medição fechada até ${refDay}.`}
      ctx={ctx}
    >
      <Block
        title={`Avanço e apropriação em ${refDay}`}
        desc="Avanço físico real e planejado no peso vigente, pacotes com custo apropriado e itens do orçamento ainda sem pacote."
      >
        <div className={`dsh-mini${paper ? ' compact' : ''}`}>
          <Mini
            label="Físico real × planejado"
            value={measured ? `${pct(data.real ?? 0)} × ${pct(data.planned ?? 0)}` : '—'}
            hint={noBaseline ? `sem linha de base · ${weightingText(data)}` : weightingText(data)}
          />
          {money && (
            <Mini
              label="Apropriado aos pacotes"
              value={assignedShare === undefined ? '—' : shareLabel(assignedShare)}
              hint={loaded > 0 ? `do orçamento de ${formatMoney(loaded)}` : 'nenhum orçamento carregado'}
            />
          )}
          <Mini
            label="Pacotes com custo"
            value={`${data.servicesWithCost}/${data.services}`}
            hint={
              data.weighting === 'cost' && data.servicesWithCost < data.services
                ? 'os sem orçamento próprio pesam só o indireto'
                : 'pacotes com blocos na Linha de Balanço'
            }
          />
          <Mini label="Itens sem pacote" value={data.unassignedItems} hint="itens do orçamento não apropriados" />
          <Mini
            label="Medição"
            value={data.measurementNumber !== undefined ? `nº ${data.measurementNumber}` : '—'}
            hint={
              data.measurementDate
                ? `fechada em ${formatDate(data.measurementDate)}`
                : noBaseline
                  ? 'sem linha de base'
                  : `nenhuma fechada até ${refDay}`
            }
          />
          <Mini label="Orçamento do Sienge" value={data.siengeLinked ? 'Ligado' : 'Não ligado'} hint="Configurações da obra" />
        </div>
      </Block>
      <Block
        title="Em reais"
        desc="Valor agregado e planejado só com linha de base, medição fechada e peso por custo. Desvio negativo = o executado vale menos que o planejado na data."
      >
        {moneyTable ? (
          <>
            <Grid table={moneyTable} />
            {whyNoEarned && !earnedReady && <p className="dsh-callout">{whyNoEarned}</p>}
          </>
        ) : (
          <p className="dsh-empty">Os valores em reais não aparecem para o papel Consulta, como na visão Custos.</p>
        )}
      </Block>
    </Frame>
  );
}

// ─── 1.4 · Quadro de Restrições ─────────────────────────────────────────────────────────────────────
/** As barras "Em aberto por etiqueta" (01/12/2026): MAT, MO, SST e Método sempre, mesmo com zero, e "Sem etiqueta"
 * (cards anteriores à etiqueta obrigatória, em cinza) quando houver; entre parênteses, os vencidos. */
export const restrictionTagRows = (data: Pick<RestrictionsBlock, 'byTag'>) =>
  (data.byTag ?? []).map(item => ({
    label: item.overdue ? `${item.label} (${plural(item.overdue, 'vencido', 'vencidos')})` : item.label,
    value: item.open,
    muted: item.tag === null,
  }));

/** Desde 01/12/2026 o quadro tem três blocos: os cartões, os abertos por etiqueta e os abertos por responsável. Na
 * tela, três colunas, com a etiqueta em barras. No papel o quadro divide a folha com a Linha de Balanço (e o Custo,
 * embaixo) e três colunas espremem os cartões e cortam os nomes dos responsáveis: ficam duas colunas, a etiqueta
 * vira uma linha de texto e vai em cima dos responsáveis (medido no Chromium em A4 com os três quadros na folha). */
export function RestrictionsPanel({ data, variant, ctx }: { data: RestrictionsBlock; variant: Variant; ctx: ExtrasPanelContext }) {
  const asOf = dayMonth(data.asOf);
  const paper = variant === 'paper';
  const tags = data.byTag ?? [];
  const untagged = tags.some(item => item.tag === null);
  const empty = <p className="dsh-empty">Nenhum card em aberto em {asOf}.</p>;
  const byTag = paper ? (
    <Block title="Em aberto por etiqueta" desc="Entre parênteses, os vencidos.">
      {data.open ? (
        <p className="dsh-legend" style={{ marginTop: 0 }}>
          {tags.map(item => (
            <span key={item.label} title={item.tag ? PENDING_TAG_NAMES[item.tag] : undefined}>
              {item.label} <b>{item.open}</b>
              {item.overdue ? ` (${plural(item.overdue, 'vencido', 'vencidos')})` : ''}
            </span>
          ))}
        </p>
      ) : (
        empty
      )}
    </Block>
  ) : (
    <Block
      title="Em aberto por etiqueta"
      desc={`MAT = material, MO = mão de obra, SST = segurança do trabalho; entre parênteses, os vencidos.${
        untagged ? ' Sem etiqueta = card criado antes de a etiqueta ser obrigatória.' : ''
      }`}
    >
      {data.open ? <HBars rows={restrictionTagRows(data)} /> : empty}
    </Block>
  );
  const byResponsible = (
    <Block title="Em aberto por responsável" desc="Os 5 responsáveis com mais cards em aberto; entre parênteses, os vencidos.">
      {data.byResponsible.length ? (
        <HBars
          rows={data.byResponsible.map(row => ({
            label: row.overdue ? `${row.name} (${plural(row.overdue, 'vencido', 'vencidos')})` : row.name,
            value: row.open,
          }))}
        />
      ) : (
        empty
      )}
    </Block>
  );
  return (
    <Frame
      variant={variant}
      title="Aba 1.4 · Quadro de Restrições"
      desc={`Cards do Kanban em ${asOf}; concluídos, cancelados e criados ${ctx.periodIn}.`}
      columns={3}
      ctx={ctx}
    >
      <Block
        title={`Cards em ${asOf}`}
        desc="Em aberto = A fazer, Fazendo e Pausado (o prazo não para na pausa). Vencido = passou da entrega sem concluir."
      >
        <div className={`dsh-mini${paper ? ' compact' : ''}`}>
          <Mini
            label="Em aberto"
            value={data.open}
            hint={`${data.byStatus.todo} a fazer · ${data.byStatus.doing} fazendo · ${data.byStatus.paused} pausado`}
          />
          <Mini label="Vencidos" value={data.overdue} tone={data.overdue > 0 ? 'bad' : undefined} hint="passaram da entrega" />
          <Mini
            label="Começo atrasado"
            value={data.startOverdue}
            tone={data.startOverdue > 0 ? 'warn' : undefined}
            hint={'em A fazer, depois do "começar até"'}
          />
          <Mini
            label={`Concluídos ${ctx.periodIn}`}
            value={data.doneInPeriod}
            tone={data.doneInPeriod > 0 ? 'good' : undefined}
            hint={`${data.createdInPeriod} criados · ${data.cancelledInPeriod} cancelados`}
          />
        </div>
      </Block>
      {paper ? (
        <div style={{ display: 'grid', gap: 8, alignContent: 'start', minWidth: 0 }}>
          {byTag}
          {byResponsible}
        </div>
      ) : (
        <>
          {byTag}
          {byResponsible}
        </>
      )}
    </Frame>
  );
}

// ─── 3.2 · Histograma ───────────────────────────────────────────────────────────────────────────────
export function HeadcountPanel({ data, variant, ctx }: { data: HeadcountBlock; variant: Variant; ctx: ExtrasPanelContext }) {
  const paper = variant === 'paper';
  const none = data.manDays === 0;
  // No papel, só os 6 pontos mais recentes: a folha tem altura fixa.
  const series = paper ? data.series.slice(-6) : data.series;
  const grain = data.seriesGrain === 'semana' ? 'semana' : 'mês';
  // Desde 01/12/2026 `companies` traz todas as empresas: o gráfico continua com as 5 maiores, e as listas
  // inteiras ficam nas tabelas (na tela, abaixo; no PDF, nas folhas "Listas completas").
  const top = data.companies.slice(0, SCREEN_ROWS);
  return (
    <Frame
      variant={variant}
      title="Aba 3.2 · Histograma de mão de obra"
      desc={`Efetivo lançado ${ctx.periodIn}, até ${dayMonth(ctx.end)}. A média conta só os dias úteis lançados.`}
      columns={3}
      ctx={ctx}
      more={
        paper ? undefined : (
          <>
            <Block
              title="Empresas"
              desc={`Todas as empresas lançadas ${ctx.periodIn}, da que tem mais homens-dia para a que tem menos. Dias = dias com a empresa na obra; média = pessoas por dia nesses dias; pico = o maior dia.`}
            >
              {data.companies.length ? (
                <ScreenTable table={companiesTable(data)} gender="f" />
              ) : (
                <p className="dsh-empty">Nenhuma empresa lançada {ctx.periodIn}.</p>
              )}
            </Block>
            <Block
              title="Funções"
              desc={`Todas as funções lançadas ${ctx.periodIn} (coluna Função da aba 3.2), na mesma ordem e com as mesmas contas.`}
            >
              {data.roles.length ? (
                <ScreenTable table={rolesTable(data)} gender="f" />
              ) : (
                <p className="dsh-empty">Nenhuma função lançada {ctx.periodIn}.</p>
              )}
            </Block>
          </>
        )
      }
    >
      <Block
        title={`Efetivo ${ctx.periodOf}`}
        desc="Média de pessoas por dia útil lançado, o maior dia e a parcela de empreiteiros nos homens-dia."
      >
        <div className={`dsh-mini${paper ? ' compact' : ''}`}>
          <Mini label="Efetivo médio" value={none ? '—' : crewLabel(data.dailyAverage)} hint="por dia útil lançado" />
          <Mini label="Pico" value={none ? '—' : data.peak} hint={data.peakDay ? `em ${dayMonth(data.peakDay)}` : undefined} />
          <Mini
            label="Empreiteiros"
            value={none ? '—' : shareLabel(data.contractorShare)}
            hint={`de ${plural(data.manDays, 'homem-dia', 'homens-dia')}`}
          />
          <CoverageMini coverage={data.coverage} />
          {/* No papel o painel tem altura fixa: as observações saem na folha "Listas completas". */}
          {!paper && <Mini label="Observações" value={data.notes} hint="linhas com falta, atestado ou day off" />}
        </div>
        <MissingDays coverage={data.coverage} what="lançamento" />
        {none && data.lastDay && <p className="dsh-empty">Último dia lançado: {formatDate(data.lastDay)}.</p>}
      </Block>
      <Block title={`Efetivo médio por ${grain}`} desc={`Média por dia útil lançado em cada ${grain}.`}>
        {series.length ? (
          <HBars rows={series.map(point => ({ label: point.label, value: Math.round(point.value) }))} />
        ) : (
          <p className="dsh-empty">Nenhum lançamento {ctx.periodIn}.</p>
        )}
      </Block>
      <Block
        title="Maiores equipes"
        desc={`As 5 empresas com mais homens-dia ${ctx.periodIn}; o número é a equipe média nos dias em que esteve na obra.`}
      >
        {top.length ? (
          <HBars
            rows={top.map(company => ({
              label: company.own ? `${company.name} (próprio)` : company.name,
              value: Math.round(company.averagePresent),
            }))}
          />
        ) : (
          <p className="dsh-empty">Nenhuma empresa lançada {ctx.periodIn}.</p>
        )}
      </Block>
    </Frame>
  );
}

// ─── 3.3 · Produtividade ────────────────────────────────────────────────────────────────────────────
export function ProductionPanel({ data, variant, ctx }: { data: ProductionBlock; variant: Variant; ctx: ExtrasPanelContext }) {
  const paper = variant === 'paper';
  const services = data.services.slice(0, SCREEN_ROWS);
  const perManDayDesc = 'produção total ÷ homens-dia das linhas medidas (não é a RUP)';
  return (
    <Frame
      variant={variant}
      title="Aba 3.3 · Controle de produtividade"
      desc={`Lançamentos ${ctx.periodIn}, até ${dayMonth(ctx.end)}. Produção em branco é "a medir", não zero.`}
      ctx={ctx}
      more={
        paper ? undefined : (
          <>
            <Block
              title="Empreiteiros"
              desc={`Todos os empreiteiros (coluna Empreiteiro da aba 3.3) com lançamento ${ctx.periodIn}, por homens-dia: lançamentos, quantos já medidos e serviços diferentes.`}
            >
              {data.contractors.length ? (
                <ScreenTable table={contractorsTable(data)} gender="m" />
              ) : (
                <p className="dsh-empty">Nenhum empreiteiro lançado {ctx.periodIn}.</p>
              )}
            </Block>
            <Block title="Serviços a medir" desc={`Todos os serviços com lançamento ainda sem produção ${ctx.periodIn}, por homens-dia.`}>
              {data.unmeasured.length ? (
                <ScreenTable table={unmeasuredTable(data)} gender="m" />
              ) : (
                <p className="dsh-empty">Nenhum serviço a medir {ctx.periodIn}.</p>
              )}
            </Block>
          </>
        )
      }
    >
      <Block
        title={`Lançamentos ${ctx.periodOf}`}
        desc="Equipes lançadas, quanto delas já tem produção medida e em quantos dias úteis houve lançamento."
      >
        <div className={`dsh-mini${paper ? ' compact' : ''}`}>
          <Mini label="Lançamentos" value={data.entries} hint={plural(data.manDays, 'homem-dia', 'homens-dia')} />
          <Mini
            label="Com produção medida"
            value={data.measuredShare === undefined ? '—' : shareLabel(data.measuredShare)}
            hint={data.entries ? `${data.pending} a medir` : `nenhum lançamento ${ctx.periodIn}`}
          />
          <CoverageMini coverage={data.coverage} />
          {/* 01/12/2026. No papel é o quarto cartão da grade de dois: não aumenta a altura do painel. */}
          <Mini
            label="Profissionais × ajudantes"
            value={`${oneDecimal(data.professionals)} × ${oneDecimal(data.helpers)}`}
            hint="homens-dia"
          />
          {!paper && <Mini label="Observações" value={data.notes} hint="linhas com Obs. (trecho, pavimento, parada)" />}
        </div>
        <MissingDays coverage={data.coverage} what="lançamento" />
        {!data.entries && data.lastDay && <p className="dsh-empty">Último dia lançado: {formatDate(data.lastDay)}.</p>}
      </Block>
      {paper ? (
        <Block title="Produção por homem-dia" desc={`Os 5 serviços medidos com mais homens-dia: ${perManDayDesc}.`}>
          {services.length ? (
            <div className="dsh-grid">
              <div className="thd" style={{ gridTemplateColumns: 'minmax(0, 1fr) 96px 64px' }}>
                <span>Serviço</span>
                <span className="num">Por homem-dia</span>
                <span className="num">H-dia</span>
              </div>
              {services.map(service => (
                <div key={`${service.key}|${service.unit}`} style={{ gridTemplateColumns: 'minmax(0, 1fr) 96px 64px' }}>
                  <span className="txt" title={service.name}>
                    {service.name}
                  </span>
                  <span className="num">
                    {oneDecimal(service.perManDay)} {service.unit}/Hd
                  </span>
                  <span className="num plain">{service.manDays}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="dsh-empty">Nenhum serviço com produção medida {ctx.periodIn}.</p>
          )}
        </Block>
      ) : (
        <Block
          title="Serviços medidos"
          desc={`Todos os serviços medidos ${ctx.periodIn}, por homens-dia. Por H-dia = ${perManDayDesc}; melhor e pior = o maior e o menor num lançamento; Lanç. = lançamentos medidos.`}
        >
          {data.services.length ? (
            <ScreenTable table={servicesTable(data)} gender="m" />
          ) : (
            <p className="dsh-empty">Nenhum serviço com produção medida {ctx.periodIn}.</p>
          )}
        </Block>
      )}
    </Frame>
  );
}

// ─── 3.4 · Diário de Obra ───────────────────────────────────────────────────────────────────────────
/** Clima do dia, do melhor para o pior, e situação dos equipamentos, com as cores da paleta dos gráficos (a
 * legenda escreve o nome ao lado de cada cor). Exportadas para o Dashboard geral usar as mesmas. */
export const DAILY_WEATHER_COLORS: Record<DailyWeather, string> = {
  fine: CHART.onTime,
  light_rain: '#8cc6e4',
  heavy_rain: CHART.planned,
  unworkable: CHART.late,
};
export const DAILY_EQUIPMENT_COLORS: Record<DailyEquipmentStatus, string> = {
  in_use: CHART.planned,
  idle: CHART.baseline,
  out_of_order: CHART.late,
};

/** "Empresas sem ligação" (14/12/2026): quantas empresas da lista de presença da obra estão sem ligação com o Sienge
 * agora, em âmbar quando há alguma. É retrato de hoje (o agendador olha os últimos 30 dias), não do período. */
function UnlinkedMini({ count }: { count: number }) {
  return (
    <Mini
      label="Empresas sem ligação"
      value={count}
      tone={count > 0 ? 'warn' : undefined}
      hint={count > 0 ? 'com o Sienge, hoje (lista dos últimos 30 dias)' : 'todas ligadas ao Sienge hoje'}
    />
  );
}

/** Mão de obra no Sienge (14/12/2026, empresa sem ligação; caso do Blentt de 02 a 14/12/2026, com 18 a 25 pessoas a
 * menos no Sienge): "efetivo na lista × efetivo no Sienge" dos diários enviados com a foto do envio e as empresas da
 * obra sem ligação agora. Na tela, três blocos: os números, "De fora" e "No coringa", com "Ver todas (N)"; no papel, um
 * bloco com os números e as duas listas numa tabela de até `CREW_PAPER_ROWS` linhas (o resto em "Listas completas").
 * Sem diário enviado com a foto no período, só o aviso e as empresas sem ligação. */
export function CrewBlocks({ crew, paper, ctx }: { crew: DailyCrewBlock; paper: boolean; ctx: ExtrasPanelContext }) {
  const unlinked = crew.unlinkedCompanies;
  const share = crewShareLabel(crew);
  const numbers = crew.reports ? (
    <div className={`dsh-mini${paper ? ' compact' : ''}`} role="group" aria-label={`Mão de obra no Sienge: ${crewSummaryText(crew)}`}>
      <Mini
        label="Foram ao Sienge"
        value={
          <>
            {crew.toSienge} de {crew.listed}
            {share && (
              <>
                {' '}
                <span className={`dsh-tag ${crewTone(crew)}`}>{share}</span>
              </>
            )}
          </>
        }
        hint={`pessoas·dia em ${plural(crew.reports, 'diário', 'diários')}`}
      />
      <Mini label="No coringa" value={crew.wildcard} hint={crew.wildcard ? 'foram no tipo coringa' : 'ninguém no coringa'} />
      <Mini
        label="De fora"
        value={crew.excluded}
        tone={crew.excluded > 0 ? 'bad' : undefined}
        hint={crew.excluded ? 'não foram ao Sienge' : 'ninguém de fora'}
      />
      {unlinked !== null && <UnlinkedMini count={unlinked} />}
    </div>
  ) : (
    <>
      <p className="dsh-empty">
        Nenhum diário enviado {ctx.periodIn} com a mão de obra registrada no envio (o registro começou em 14/12/2026).
      </p>
      {unlinked !== null && (
        <div className={`dsh-mini${paper ? ' compact' : ''}`} style={{ marginTop: 8 }}>
          <UnlinkedMini count={unlinked} />
        </div>
      )}
    </>
  );
  const title = 'Mão de obra no Sienge';
  if (paper) {
    const table = crewPaperTable(crew);
    return (
      <Block title={title} desc={`Lista de presença no envio × Sienge, em pessoas·dia, ${CREW_SCOPE}.`}>
        {numbers}
        {crew.reports > 0 &&
          (table.rows.length ? (
            <>
              <Grid table={table} rows={table.rows.slice(0, CREW_PAPER_ROWS)} />
              {table.rows.length > CREW_PAPER_ROWS && (
                <p className="dsh-legend">
                  <span>E mais {table.rows.length - CREW_PAPER_ROWS}: as listas inteiras estão na folha &quot;Listas completas&quot;.</span>
                </p>
              )}
            </>
          ) : (
            <p className="dsh-empty">Ninguém de fora nem no coringa.</p>
          ))}
      </Block>
    );
  }
  return (
    <>
      <Block
        title={title}
        desc={`Pessoas da lista de presença no envio × as que foram ao Sienge (por ligação, nome igual ou coringa), em pessoas·dia, ${CREW_SCOPE}.`}
      >
        {numbers}
      </Block>
      {crew.reports > 0 && (
        <>
          <Block title="De fora do Sienge" desc="Empresas da lista que não foram ao Sienge: sem ligação, sem nome igual e sem coringa.">
            {crew.excludedCompanies.length ? (
              <ScreenTable table={crewCompaniesTable(crew, 'excluded')} gender="f" />
            ) : (
              <p className="dsh-empty">Ninguém ficou de fora {ctx.periodIn}.</p>
            )}
          </Block>
          <Block title="No coringa" desc="Empresas que foram ao Sienge no tipo coringa da conta, provisório até alguém fazer a ligação.">
            {crew.wildcardCompanies.length ? (
              <ScreenTable table={crewCompaniesTable(crew, 'wildcard')} gender="f" />
            ) : (
              <p className="dsh-empty">Ninguém foi no coringa {ctx.periodIn}.</p>
            )}
          </Block>
        </>
      )}
    </>
  );
}

/** Os responsáveis pelo diário no quadro 3.4 (20/12/2026, regra 10 do modelo aprovado): "Responsáveis: Mariana Costa e
 * Pedro Lima · lembrete às 10h e às 15h"; na obra ligada ao Sienge em que ninguém recebe o lembrete, o aviso em âmbar.
 * Sem a informação (banco sem a migração 0082), nada. Na tela e no papel, numa linha. */
export function DailyResponsiblesLine({ responsibles }: { responsibles: DailyResponsiblesBlock | undefined }) {
  if (!responsibles) return null;
  if (dailyWithoutResponsible(responsibles))
    return (
      <p className="dsh-callout warn">
        <b>Sem responsável:</b> ninguém recebe o {DAILY_REMINDER_TIMES}
        {responsibles.blocked ? ` (${plural(responsibles.blocked, 'marcado não recebe', 'marcados não recebem')})` : ''}. Marque um
        responsável em Configurações da obra.
      </p>
    );
  const reminder = responsibles.names.length && responsibles.siengeLinked !== false ? ` · ${DAILY_REMINDER_TIMES}` : '';
  return (
    <p className="dsh-legend">
      <span>
        <b>Responsáveis:</b> {dailyResponsiblesText(responsibles)}
        {reminder}
      </span>
    </p>
  );
}

/** O quadro 3.4 (01/12/2026): todos os campos do `DailyBlock`. Na tela, duas faixas de blocos; no PDF, um painel
 * na folha "Diário de Obra", com as ocorrências e os equipamentos por tipo até `DAILY_PAPER_ROWS` (a lista
 * inteira, quando passa disso, vai para "Listas completas"). Desde 14/12/2026, com a seção `crew`, a terceira faixa
 * "Mão de obra no Sienge" (`CrewBlocks`); no papel, o sexto bloco do painel. Desde 20/12/2026, no bloco dos diários,
 * os responsáveis pelo lembrete (`DailyResponsiblesLine`). */
export function DailyPanel({ data, variant, ctx }: { data: DailyBlock; variant: Variant; ctx: ExtrasPanelContext }) {
  const paper = variant === 'paper';
  const withWeather = weatherTotal(data);
  const withoutShift = Math.max(0, data.reports - withWeather);
  const equipmentTotal = DAILY_EQUIPMENT_STATUS.reduce((sum, status) => sum + data.equipment[status], 0);
  const noLists = !data.eventTypes.length && !data.equipmentTypes.length && !equipmentTotal;
  const paperRest = (count: number) =>
    count > DAILY_PAPER_ROWS ? (
      <p className="dsh-legend">
        <span>E mais {count - DAILY_PAPER_ROWS}: a lista inteira está na folha &quot;Listas completas&quot;.</span>
      </p>
    ) : null;
  const events = data.eventTypes.length ? (
    paper ? (
      <>
        <HBars rows={data.eventTypes.slice(0, DAILY_PAPER_ROWS).map(row => ({ label: row.label, value: row.count }))} />
        {paperRest(data.eventTypes.length)}
      </>
    ) : (
      <Expandable items={data.eventTypes} gender="f">
        {rows => <HBars rows={rows.map(row => ({ label: row.label, value: row.count }))} />}
      </Expandable>
    )
  ) : (
    <p className="dsh-empty">Nenhuma ocorrência {ctx.periodIn}.</p>
  );
  const equipmentGrid = equipmentTable(data);
  const equipmentTypes = data.equipmentTypes.length ? (
    paper ? (
      <>
        <Grid table={equipmentGrid} rows={equipmentGrid.rows.slice(0, DAILY_PAPER_ROWS)} />
        {paperRest(data.equipmentTypes.length)}
      </>
    ) : (
      <ScreenTable table={equipmentGrid} gender="m" />
    )
  ) : null;
  return (
    <Frame
      variant={variant}
      title="Aba 3.4 · Diário de Obra"
      desc={`Diários com data ${ctx.periodIn}, até ${dayMonth(ctx.end)}: um por dia, enviado ao Sienge ou em rascunho. A mão de obra do diário é o histograma (3.2).`}
      columns={3}
      paperColumns={3}
      ctx={ctx}
      extra={data.crew ? <CrewBlocks crew={data.crew} paper={paper} ctx={ctx} /> : undefined}
      more={
        // Sem ocorrência e sem equipamento no período (o comum em 01/12/2026), a faixa some e o terceiro bloco
        // diz isso numa linha, em vez de dois blocos vazios.
        noLists ? undefined : (
          <>
            <Block title="Ocorrências por tipo" desc={`Todos os tipos lançados ${ctx.periodIn}, do mais frequente ao menos.`}>
              {events}
            </Block>
            <Block title="Equipamentos" desc="Quantidade × dias, somada por situação; por tipo, do mais usado ao menos, com os quebrados.">
              {equipmentTotal ? (
                <StackBar
                  ariaLabel={`Equipamentos por situação: ${DAILY_EQUIPMENT_STATUS.map(status => `${DAILY_EQUIPMENT_STATUS_LABEL[status]} ${data.equipment[status]}`).join(', ')}`}
                  segments={DAILY_EQUIPMENT_STATUS.map(status => ({
                    label: DAILY_EQUIPMENT_STATUS_LABEL[status],
                    value: data.equipment[status],
                    color: DAILY_EQUIPMENT_COLORS[status],
                  }))}
                />
              ) : (
                <p className="dsh-empty">Nenhum equipamento lançado {ctx.periodIn}.</p>
              )}
              {equipmentTypes}
            </Block>
          </>
        )
      }
    >
      <Block
        title={`Diários ${ctx.periodOf}`}
        desc="Enviados ao Sienge e em rascunho; recusado = rascunho cuja última tentativa de envio o Sienge recusou."
      >
        <div className={`dsh-mini${paper ? ' compact' : ''}`}>
          <Mini label="Diários" value={data.reports} hint={`${data.sent} enviados · ${data.drafts} em rascunho`} />
          <Mini label="Enviados ao Sienge" value={data.sent} hint={`de ${data.reports}`} />
          <Mini label="Rascunhos" value={data.drafts} hint="ainda não enviados" />
          <Mini
            label="Recusados pelo Sienge"
            value={data.failed}
            tone={data.failed > 0 ? 'bad' : undefined}
            hint={data.failed ? 'rascunhos com a última tentativa recusada' : 'nenhuma recusa'}
          />
          <CoverageMini coverage={data.coverage} label="Dias com diário" />
          <Mini
            label="Último diário"
            value={data.lastDay ? dayMonth(data.lastDay) : '—'}
            hint={data.lastSentDay ? `último enviado: ${formatDate(data.lastSentDay)}` : 'nenhum enviado ao Sienge'}
          />
        </div>
        <MissingDays coverage={data.coverage} what="diário" />
        <DailyResponsiblesLine responsibles={data.responsibles} />
      </Block>
      <Block title="Clima e turnos" desc="Clima do dia = o pior entre os turnos do diário; turnos trabalhados somados no período.">
        {withWeather ? (
          <StackBar
            ariaLabel={`Diários por clima: ${DAILY_WEATHER_KEYS.map(key => `${DAILY_WEATHER_LABEL[key]} ${data.weather[key]}`).join(', ')}`}
            segments={DAILY_WEATHER_KEYS.map(key => ({
              label: DAILY_WEATHER_LABEL[key],
              value: data.weather[key],
              color: DAILY_WEATHER_COLORS[key],
            }))}
          />
        ) : (
          <p className="dsh-empty">Nenhum diário com turno {ctx.periodIn}.</p>
        )}
        {withoutShift > 0 && (
          <p className="dsh-legend">
            <span>{plural(withoutShift, 'diário sem turno não entra', 'diários sem turno não entram')} no clima.</span>
          </p>
        )}
        <div className="dsh-mini compact" style={{ marginTop: 8 }}>
          {DAILY_SHIFT_KEYS.map(key => (
            <Mini key={key} label={DAILY_SHIFT_LABEL[key]} value={data.shifts[key]} hint="turnos" />
          ))}
        </div>
      </Block>
      <Block title="Atividades, chuva e fotos" desc="Atividades lançadas nos diários, índice pluviométrico e fotos do período.">
        <div className={`dsh-mini${paper ? ' compact' : ''}`}>
          <Mini label="Atividades" value={data.tasks} hint={`${data.tasksFromPlan} do curto prazo`} />
          <Mini
            label="Chuva acumulada"
            value={data.rainfallDays ? rainLabel(data.rainfall) : '—'}
            hint={data.rainfallDays ? `em ${plural(data.rainfallDays, 'diário', 'diários')}` : 'índice não informado'}
          />
          <Mini
            label="Ocorrências"
            value={data.events}
            hint={data.events ? plural(data.eventTypes.length, 'tipo', 'tipos') : `nenhuma ${ctx.periodIn}`}
          />
          <Mini
            label="Fotos"
            value={data.photos}
            hint={data.photosPending ? `${data.photosPending} ainda não foram ao Sienge` : data.photos ? 'todas no Sienge' : 'nenhuma foto'}
          />
        </div>
        {noLists && <p className="dsh-empty">Nenhuma ocorrência nem equipamento nos diários {ctx.periodIn}.</p>}
      </Block>
    </Frame>
  );
}

// ─── 4.1 · Segurança do trabalho ────────────────────────────────────────────────────────────────────
/** A linha de baixo do "Risco de morte em aberto" da aba 0: há quantos dias o mais antigo espera (até o sábado
 * final, ou até hoje no período em andamento), como no Dashboard geral. */
export function deathOpenHint(death: PortfolioSafety['death']): string {
  if (!death.open) return 'nenhum aberto';
  const oldest = death.oldestOpenDays ?? 0;
  const age = oldest === 0 ? 'aberto hoje' : `há ${plural(oldest, 'dia', 'dias')}`;
  return death.open === 1 ? age : `o mais antigo ${age}`;
}

/** A linha de baixo de "Risco de morte: dias para resolver": quantos finalizados no período entraram na média. */
export function deathAverageHint(death: PortfolioSafety['death'], periodIn: string): string {
  if (!death.resolved) return `nenhum finalizado ${periodIn}`;
  return death.resolved === 1 ? `média do único finalizado ${periodIn}` : `média dos ${death.resolved} finalizados ${periodIn}`;
}

/** Desde 09/12/2026 (pedido do usuário, a partir do e-mail da equipe de SST) o bloco "Por consequência" traz, embaixo
 * da barra, o risco de morte da obra, com os mesmos números do Dashboard geral: em aberto no sábado final, com a
 * idade do mais antigo, e a média de dias para resolver os finalizados no período (`death`, de `buildSafetyBlock`).
 * Fica ali, e não no primeiro bloco, porque no PDF o quadro divide a folha com outros três e o primeiro bloco não
 * comporta mais uma linha de cartões. */
export function SafetyPanel({ data, variant, ctx }: { data: PortfolioSafety; variant: Variant; ctx: ExtrasPanelContext }) {
  const paper = variant === 'paper';
  const refDay = dayMonth(ctx.end);
  const diff = data.open - data.openAtStart;
  const death = data.death;
  const made = data.byConsequence.reduce((sum, value) => sum + value, 0);
  const types = data.byType.slice(0, paper ? 4 : 6);
  return (
    <Frame
      variant={variant}
      title="Aba 4.1 · Segurança do trabalho"
      desc={`Apontamentos da vistoria feitos e finalizados ${ctx.periodIn}; em aberto em ${refDay}.`}
      columns={3}
      ctx={ctx}
    >
      <Block
        title={`Apontamentos ${ctx.periodOf}`}
        desc="Feitos pela data do apontamento, finalizados pela data de correção; em aberto é o retrato do sábado final."
      >
        <div className={`dsh-mini${paper ? ' compact' : ''}`}>
          <Mini label={`Apontados ${ctx.periodIn}`} value={data.opened} />
          <Mini
            label={`Finalizados ${ctx.periodIn}`}
            value={data.resolved}
            tone={data.resolved > 0 ? 'good' : undefined}
            hint={
              data.averageDaysToResolve === undefined
                ? 'nenhum finalizado'
                : `${oneDecimal(data.averageDaysToResolve)} ${data.averageDaysToResolve === 1 ? 'dia' : 'dias'} em média`
            }
          />
          <Mini
            label={`Em aberto em ${refDay}`}
            value={data.open}
            tone={data.openOver7 > 0 ? 'bad' : data.open > 0 ? 'warn' : undefined}
            hint={`${data.openOver7} há mais de 7 dias · ${diff === 0 ? 'mesmo número do início' : `${signedDays(diff)} no período`}`}
          />
        </div>
      </Block>
      <Block
        title="Por consequência"
        desc={`Os ${plural(made, 'apontamento feito', 'apontamentos feitos')} ${ctx.periodIn}, da mais grave para a mais leve.`}
      >
        {made ? (
          <StackBar
            ariaLabel={`Apontamentos por consequência: ${SAFETY_CONSEQUENCES.map((name, index) => `${name} ${data.byConsequence[index] ?? 0}`).join(', ')}`}
            segments={SAFETY_CONSEQUENCES.map((name, index) => ({
              label: name,
              value: data.byConsequence[index] ?? 0,
              color: SAFETY_CONSEQUENCE_COLORS[index],
            }))}
          />
        ) : (
          <p className="dsh-empty">Nenhum apontamento feito {ctx.periodIn}.</p>
        )}
        <div className={`dsh-mini${paper ? ' compact' : ''}`} style={{ marginTop: paper ? 6 : 10 }}>
          <Mini
            label={`Risco de morte em aberto em ${refDay}`}
            value={death.open}
            tone={death.open > 0 ? 'bad' : 'good'}
            hint={deathOpenHint(death)}
          />
          <Mini
            label="Risco de morte: dias para resolver"
            value={death.averageDaysToResolve === undefined ? '—' : oneDecimal(death.averageDaysToResolve)}
            hint={deathAverageHint(death, ctx.periodIn)}
          />
        </div>
      </Block>
      <Block title="Por tipo" desc={`Os tipos com mais apontamentos feitos ${ctx.periodIn}.`}>
        {types.length ? (
          <HBars rows={types.map(type => ({ label: type.label, value: type.count, muted: type.key === NONE }))} />
        ) : (
          <p className="dsh-empty">Nenhum apontamento feito {ctx.periodIn}.</p>
        )}
      </Block>
    </Frame>
  );
}

// ─── 4.2 · Checklist de equipamentos ────────────────────────────────────────────────────────────────
/** Na tela, com a obra (`workId`), "N vencidos hoje" abre a aba 4.2 em "Checklists de hoje" e cada item de "Vencidos
 * hoje" abre o preenchimento dele (09/12/2026, pedido da equipe de SST, o mesmo do Dashboard geral). */
export function ChecklistPanel({
  data,
  variant,
  ctx,
  workId,
}: {
  data: ChecklistBlock;
  variant: Variant;
  ctx: ExtrasPanelContext;
  workId?: string;
}) {
  const paper = variant === 'paper';
  const links = !paper && workId ? workId : undefined;
  const done = data.due - data.pending;
  const more = data.pending - data.pendingList.length;
  const lateHint = data.due ? `${plural(data.pending, 'vencido', 'vencidos')} hoje` : 'nenhum checklist devido';
  return (
    <Frame
      variant={variant}
      title="Aba 4.2 · Checklist de equipamentos"
      desc={`Checklists devidos hoje (o quadro de vencidos é sempre o de hoje) e as inspeções feitas ${ctx.periodIn}.`}
      ctx={ctx}
    >
      <Block
        title="Equipamentos e checklists"
        desc="Devido hoje = o diário de hoje, o semanal desta semana e o mensal deste mês. Inspeções e não conformidades são as do período."
      >
        <div className={`dsh-mini${paper ? ' compact' : ''}`}>
          <Mini label="Equipamentos" value={data.equipment} hint="ativos" />
          <Mini
            label="Checklists em dia hoje"
            value={`${done}/${data.due}`}
            tone={data.pending > 0 ? 'bad' : data.due > 0 ? 'good' : undefined}
            hint={
              links && data.pending > 0 ? (
                <Link href={workPath(links, 'checklist')} title="Abrir a aba 4.2 em Checklists de hoje">
                  {lateHint}
                </Link>
              ) : (
                lateHint
              )
            }
          />
          <Mini
            label={`Não conformidades ${ctx.periodIn}`}
            value={data.nonConformities}
            tone={data.nonConformities > 0 ? 'bad' : undefined}
            hint={`em ${data.runsWithNonConformity} de ${plural(data.runsInPeriod, 'inspeção', 'inspeções')}`}
          />
        </div>
      </Block>
      <Block
        title="Vencidos hoje"
        desc={
          links
            ? 'Checklists devidos hoje e ainda sem inspeção. Clique num deles para preencher.'
            : 'Checklists devidos hoje e ainda sem inspeção.'
        }
      >
        {data.pendingList.length ? (
          <>
            <div className="dsh-grid">
              {data.pendingList.map((item, index) => (
                <div key={`${item.equipmentId}-${item.modelId}-${index}`} style={{ gridTemplateColumns: 'minmax(0, 1fr) auto' }}>
                  {links ? (
                    <Link
                      href={checklistFillPath(links, item.equipmentId, item.modelId)}
                      className="txt"
                      title={`Preencher ${item.model} de ${item.equipment}`}
                    >
                      {item.equipment}
                    </Link>
                  ) : (
                    <span className="txt" title={`${item.equipment} · ${item.model}`}>
                      {item.equipment}
                    </span>
                  )}
                  <span className="muted">{FREQUENCY_LABEL[item.frequency].toLowerCase()}</span>
                </div>
              ))}
            </div>
            {more > 0 && (
              <p className="dsh-legend">
                <span>
                  E mais {more}
                  {links ? (
                    <>
                      , em <Link href={workPath(links, 'checklist')}>Checklists de hoje</Link>
                    </>
                  ) : (
                    ''
                  )}
                  .
                </span>
              </p>
            )}
          </>
        ) : (
          <p className="dsh-empty">{data.due ? 'Nenhum checklist vencido hoje.' : 'Nenhum checklist devido hoje.'}</p>
        )}
      </Block>
    </Frame>
  );
}

// ─── Folhas "Listas completas" do PDF (01/12/2026) ──────────────────────────────────────────────────
/** Uma lista das folhas "Listas completas": tabela, ou nota só de texto (as observações do período). */
export type DetailItem =
  | { kind: 'table'; key: string; title: string; desc: string; table: GridTable }
  | { kind: 'note'; key: string; title: string; text: string };

/** Quanto cada lista ocupa, nas linhas de 17 px de `flowColumns`: cabeçalho (3) + cabeçalho da tabela (1). */
export const detailFlowItem = (item: DetailItem): FlowItem =>
  item.kind === 'table' ? { rows: item.table.rows.length, overhead: 4, split: true } : { rows: 0, overhead: 3, split: false };

/** As listas inteiras dos controles de obra presentes, na ordem do menu: 3.2 (empresas, funções, observações),
 * 3.3 (observações, serviços medidos, empreiteiros, serviços a medir) e 3.4 (ocorrências e equipamentos por tipo,
 * só quando passam do que a folha do diário mostra; desde 14/12/2026, as empresas de fora e no coringa do Sienge,
 * quando juntas passam de `CREW_PAPER_ROWS`). Lista vazia não entra; um módulo sem nenhuma lista e sem observação
 * também não. */
export function controlDetailItems(
  data: { headcount?: HeadcountBlock; production?: ProductionBlock; daily?: DailyBlock },
  ctx: Pick<ExtrasPanelContext, 'periodIn'>,
): DetailItem[] {
  const items: DetailItem[] = [];
  const table = (key: string, title: string, desc: string, grid: GridTable) => {
    if (grid.rows.length) items.push({ kind: 'table', key, title, desc, table: grid });
  };
  const { headcount, production, daily } = data;
  if (headcount && (headcount.companies.length || headcount.roles.length || headcount.notes)) {
    table(
      'empresas',
      `3.2 Histograma · ${plural(headcount.companies.length, 'empresa', 'empresas')}`,
      `Todas as empresas lançadas ${ctx.periodIn}, por homens-dia. Dias = dias com a empresa na obra; média = pessoas por dia nesses dias; pico = o maior dia.`,
      companiesTable(headcount),
    );
    table(
      'funcoes',
      `3.2 Histograma · ${plural(headcount.roles.length, 'função', 'funções')}`,
      `Todas as funções lançadas ${ctx.periodIn} (coluna Função da aba 3.2), com as mesmas contas das empresas.`,
      rolesTable(headcount),
    );
    items.push({
      kind: 'note',
      key: 'histograma-obs',
      title: '3.2 Histograma · Observações',
      text: headcount.notes
        ? `${plural(headcount.notes, 'linha', 'linhas')} do histograma ${ctx.periodIn} com "Observação" preenchida (falta, atestado, day off).`
        : `Nenhuma linha do histograma ${ctx.periodIn} com "Observação" preenchida.`,
    });
  }
  if (production && (production.services.length || production.contractors.length || production.unmeasured.length || production.notes)) {
    items.push({
      kind: 'note',
      key: 'produtividade-obs',
      title: '3.3 Produtividade · Observações',
      text: production.notes
        ? `${plural(production.notes, 'linha', 'linhas')} da produtividade ${ctx.periodIn} com "Obs." preenchida (trecho, pavimento, motivo de parada).`
        : `Nenhuma linha da produtividade ${ctx.periodIn} com "Obs." preenchida.`,
    });
    table(
      'servicos',
      `3.3 Produtividade · ${plural(production.services.length, 'serviço medido', 'serviços medidos')}`,
      'Por H-dia = produção total ÷ homens-dia das linhas medidas (não é a RUP); melhor e pior = o maior e o menor num lançamento; Lanç. = lançamentos medidos.',
      servicesTable(production),
    );
    table(
      'empreiteiros',
      `3.3 Produtividade · ${plural(production.contractors.length, 'empreiteiro', 'empreiteiros')}`,
      `Todos os empreiteiros com lançamento ${ctx.periodIn}, por homens-dia: lançamentos, quantos já medidos e serviços diferentes.`,
      contractorsTable(production),
    );
    table(
      'a-medir',
      `3.3 Produtividade · ${plural(production.unmeasured.length, 'serviço a medir', 'serviços a medir')}`,
      `Serviços com lançamento ainda sem produção ${ctx.periodIn}, por homens-dia.`,
      unmeasuredTable(production),
    );
  }
  if (daily) {
    if (daily.eventTypes.length > DAILY_PAPER_ROWS)
      table(
        'ocorrencias',
        `3.4 Diário de Obra · ${plural(daily.eventTypes.length, 'tipo de ocorrência', 'tipos de ocorrência')}`,
        `Todos os tipos de ocorrência lançados nos diários ${ctx.periodIn}, do mais frequente ao menos.`,
        eventsTable(daily),
      );
    if (daily.equipmentTypes.length > DAILY_PAPER_ROWS)
      table(
        'equipamentos',
        `3.4 Diário de Obra · ${plural(daily.equipmentTypes.length, 'tipo de equipamento', 'tipos de equipamento')}`,
        `Todos os equipamentos dos diários ${ctx.periodIn}: quantidade × dias e quantos quebrados, do mais usado ao menos.`,
        equipmentTable(daily),
      );
    // Mão de obra no Sienge (14/12/2026): as duas listas inteiras quando juntas passam do que a folha do diário mostra.
    const crew = daily.crew;
    if (crew && crew.excludedCompanies.length + crew.wildcardCompanies.length > CREW_PAPER_ROWS) {
      table(
        'sienge-de-fora',
        `3.4 Diário de Obra · ${plural(crew.excludedCompanies.length, 'empresa de fora', 'empresas de fora')} do Sienge`,
        `Empresas da lista de presença que não foram ao Sienge ${ctx.periodIn} (sem ligação, sem nome igual e sem coringa), por pessoas·dia, ${CREW_SCOPE}.`,
        crewCompaniesTable(crew, 'excluded'),
      );
      table(
        'sienge-coringa',
        `3.4 Diário de Obra · ${plural(crew.wildcardCompanies.length, 'empresa no coringa', 'empresas no coringa')} do Sienge`,
        `Empresas que foram ao Sienge no tipo coringa da conta ${ctx.periodIn}, por pessoas·dia, ${CREW_SCOPE}.`,
        crewCompaniesTable(crew, 'wildcard'),
      );
    }
  }
  return items;
}

/** Uma coluna de uma folha "Listas completas": os pedaços que `flowColumns` pôs nela. A lista que vem da coluna
 * anterior repete o título, com "(continuação)", e o cabeçalho da tabela. */
export function DetailColumn({ items, pieces }: { items: readonly DetailItem[]; pieces: readonly FlowPiece[] }) {
  return (
    <div className="dsh-panel dsh-xd">
      {pieces.map(piece => {
        const item = items[piece.item];
        if (!item) return null;
        const continued = piece.from > 0;
        return (
          <div key={`${item.key}-${piece.from}`} className="dsh-xd-p">
            <div className="dsh-xd-h">
              <h5>
                {item.title}
                {continued ? ' (continuação)' : ''}
              </h5>
              <p>{item.kind === 'table' ? item.desc : item.text}</p>
            </div>
            {item.kind === 'table' && <Grid table={item.table} rows={item.table.rows.slice(piece.from, piece.to)} />}
          </div>
        );
      })}
    </div>
  );
}
