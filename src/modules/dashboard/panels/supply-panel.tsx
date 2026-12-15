'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { hasSectionAccess } from '@/application/module-access';
import {
  CONTRACT_STEP_LABELS,
  filterSupplyRows,
  summarizeSupply,
  SUPPLY_KIND_LABELS,
  SUPPLY_KIND_TAGS,
  SUPPLY_SITUATION_LABELS,
  type MissingStandardActivity,
  type SupplyRow,
  type SupplySituation,
  type SupplySummary,
  type SupplyWorkResponse,
} from '@/domain/supply';
import { DEFAULT_SUPPLY_PARAMS, supplyPath } from '@/modules/dashboard/suprimentos/supply-view';
import { useDeveloper, useModules } from '@/modules/planejamento/planning-provider';
import { fetchSupplyWork, SupplyApiError } from '@/modules/suprimentos/api';
import { formatDate, workPath } from '@/shared/format';
import { plural, type PanelState, type Tone } from '../model';
import {
  Block,
  Frame,
  Grid,
  Mini,
  NAME,
  ScreenTable,
  type DetailItem,
  type ExtrasPanelContext,
  type GridTable,
  type Variant,
} from '../extras/panels';

/** Quadro "Suprimentos da obra" da aba 0 (cronograma de suprimentos, 15/12/2026, regra 15 do modelo: os mesmos
 * números em todo lugar). Lê `GET /api/suprimentos/obra?workId=` (`fetchSupplyWork`), a mesma conta da aba
 * Suprimentos do Dashboard geral (`computeWorkSupplyRows` de `@/domain/supply`), e mostra o recorte que a aba abre
 * (`filterSupplyRows`: material e equipamento, sem serviço já iniciado, D8 e regra 12):
 *
 * - as contratações da obra por situação (atrasada, começar em até 30 dias, próximos 90 dias, programada, em
 *   andamento, contratada, sem data);
 * - as próximas contratações (atrasadas e de até 30 dias primeiro, `summarizeSupply`): na tela 5 e "Ver todas";
 *   no PDF as primeiras `SUPPLY_PANEL_PAPER_ROWS` e, passando, a lista inteira nas listas completas;
 * - quantas atividades do macrofluxo padrão faltam na Linha de Balanço da obra (`work.status.missing`, o mesmo aviso
 *   da aba 1.1), com o link para a Linha de Balanço.
 *
 * É o retrato de HOJE (a Linha de Balanço lida na hora): não segue o período nem os filtros de empreiteiro e
 * pavimento. O "cotar junto" é de várias obras e fica na aba do Dashboard geral. Some (estado `absent`) para quem não
 * tem o módulo Suprimentos nem o Longo prazo (a rota responde 403), sem a migração 0078 (`available: false`) e na
 * obra fora do cronograma (nenhum serviço ligado ao macrofluxo padrão, D7). Não é um `DashboardModule`: não entra em
 * "Quadros" nem em "Módulos sem dados", como as entradas de nota. */

/** Linhas de cada lista na folha do quadro; passando disso, a lista inteira vai para as listas completas. */
export const SUPPLY_PANEL_PAPER_ROWS = 10;
/** Atividades que faltam citadas pelo nome no quadro (o resto vira "e mais N"). */
export const SUPPLY_PANEL_MISSING_NAMES = 8;

export interface SupplyPanelView {
  today: string;
  workId: string;
  workName: string;
  /** As contratações da tela (material e equipamento, sem serviço iniciado). */
  summary: SupplySummary;
  /** Todas as a fazer e em andamento com data, por urgência (`summary.next` sem corte). */
  next: SupplyRow[];
  /** Fora do recorte: serviço já iniciado (material e equipamento) e mão de obra. */
  started: number;
  labor: number;
  missing: MissingStandardActivity[];
  /** Contratações sem data por falta de atividade na Linha de Balanço. */
  undated: number;
  calendarMissing: boolean;
}

/** O que o quadro mostra a partir da resposta da rota; nada quando o cronograma não está disponível ou a obra está
 * fora dele. Puro. */
export function supplyPanelView(response: SupplyWorkResponse): SupplyPanelView | undefined {
  if (!response.available || !response.work.status.inSchedule) return undefined;
  const rows = filterSupplyRows(response.rows);
  const summary = summarizeSupply(rows, Number.POSITIVE_INFINITY);
  return {
    today: response.today,
    workId: response.work.workId,
    workName: response.work.name,
    summary,
    next: summary.next,
    started: filterSupplyRows(response.rows, { includeStarted: true }).filter(r => r.situation === 'iniciado').length,
    labor: response.rows.filter(r => r.kind === 'mo' && r.situation !== 'iniciado').length,
    missing: response.work.status.missing,
    undated: summary.bySituation.sem_data,
    calendarMissing: response.work.status.calendarMissing,
  };
}

/** A leitura do quadro. Só pede à rota quem tem o módulo Suprimentos ou o Longo prazo (os dois que ela aceita); 403 e
 * 404 viram "ausente", como os demais quadros. O resultado guarda a obra que o produziu: trocar de obra volta a
 * "carregando" sem um setState dentro do efeito. */
export function useSupplyPanel(workId: string): PanelState<SupplyPanelView> {
  const developer = useDeveloper();
  const modules = useModules();
  const allowed = hasSectionAccess('compras', { developer, modules }) || hasSectionAccess('longo-prazo', { developer, modules });
  const [result, setResult] = useState<{ workId: string; state: PanelState<SupplyPanelView> }>();
  useEffect(() => {
    if (!allowed) return;
    let active = true;
    const settle = (state: PanelState<SupplyPanelView>) => {
      if (active) setResult({ workId, state });
    };
    fetchSupplyWork(workId)
      .then(response => {
        const view = supplyPanelView(response);
        settle(view ? { status: 'ready', data: view } : { status: 'absent' });
      })
      .catch((cause: unknown) => {
        if (cause instanceof SupplyApiError && (cause.status === 403 || cause.status === 404)) settle({ status: 'absent' });
        else settle({ status: 'error', message: cause instanceof Error ? cause.message : 'Falha na comunicação com o servidor.' });
      });
    return () => {
      active = false;
    };
  }, [allowed, workId]);
  if (!allowed) return { status: 'absent' };
  return result && result.workId === workId ? result.state : { status: 'loading' };
}

// ─── Textos e tabelas ───────────────────────────────────────────────────────────

const SITUATION_TONE: Partial<Record<SupplySituation, Tone>> = { atrasada: 'bad', urgente: 'warn', contratada: 'good' };
const TAG_TONE: Record<SupplySituation, string> = {
  atrasada: 'bad',
  urgente: 'warn',
  proximos_90: 'neutral',
  programada: 'neutral',
  andamento: 'here',
  contratada: 'good',
  iniciado: 'neutral',
  sem_data: 'neutral',
};

/** "há 12 dias", "hoje", "em 9 dias" (dias corridos até o "começar até"). */
export function supplyPanelDays(days: number): string {
  if (days === 0) return 'hoje';
  return days > 0 ? `em ${plural(days, 'dia', 'dias')}` : `há ${plural(-days, 'dia', 'dias')}`;
}

const itemText = (row: SupplyRow) => `${row.itemName}${row.front ? ` · ${row.front}` : ''}`;
const stepText = (row: SupplyRow) =>
  [
    CONTRACT_STEP_LABELS[row.step],
    row.contract?.responsible ?? '',
    row.contract?.nextAction
      ? `${row.contract.nextAction}${row.contract.nextActionOn ? ` (até ${formatDate(row.contract.nextActionOn)})` : ''}`
      : '',
  ]
    .filter(Boolean)
    .join(' · ');

/** As próximas contratações: começar até, insumo (etiqueta e frente), situação, necessidade e etapa registrada. */
export function supplyNextTable(rows: readonly SupplyRow[]): GridTable {
  return {
    label: 'Próximas contratações',
    columns: [
      { label: 'Começar até', width: '74px', kind: 'txt' },
      NAME('Insumo'),
      { label: 'Situação', width: '150px', kind: 'txt' },
      { label: 'Necessidade', width: '74px', kind: 'muted' },
      { label: 'Etapa', width: 'minmax(0, 1fr)', kind: 'txt' },
    ],
    rows: rows.map(row => ({
      key: row.key,
      title: `${row.itemName} (${SUPPLY_KIND_LABELS[row.kind]})${row.front ? ` · frente ${row.front}` : ''}\nAntecedência: ${
        row.leadDays ?? '—'
      } dias úteis${row.supplierConfirmed === false ? ' (prazo do fornecedor a confirmar)' : ''}`,
      cells: [
        row.start ? <b key="inicio">{formatDate(row.start)}</b> : '—',
        <span key="insumo">
          <span className="muted">{SUPPLY_KIND_TAGS[row.kind]}</span> {itemText(row)}
        </span>,
        <span key="situacao">
          <span className={`dsh-tag ${TAG_TONE[row.situation]}`}>{SUPPLY_SITUATION_LABELS[row.situation]}</span>
          {row.stepDue && row.situation === 'andamento' ? (
            <span className="muted"> até {formatDate(row.stepDue).slice(0, 5)}</span>
          ) : row.daysToStart !== undefined && row.situation !== 'andamento' ? (
            <span className="muted"> {supplyPanelDays(row.daysToStart)}</span>
          ) : null}
        </span>,
        row.need ? formatDate(row.need) : '—',
        stepText(row),
      ],
    })),
  };
}

/** As atividades do macrofluxo padrão que faltam na Linha de Balanço, com os insumos que ficam sem data. */
export function supplyMissingTable(missing: readonly MissingStandardActivity[]): GridTable {
  return {
    label: 'Atividades do macrofluxo padrão que faltam na Linha de Balanço',
    columns: [
      NAME('Atividade'),
      { label: 'Etapa', width: '110px', kind: 'muted' },
      { label: 'Falta', width: '92px', kind: 'muted' },
      { label: 'Insumos sem data', width: 'minmax(0, 1fr)', kind: 'txt' },
    ],
    rows: missing.map(activity => ({
      key: activity.activityId,
      cells: [
        `${activity.code ? `${activity.code} ` : ''}${activity.name}`,
        activity.stage,
        activity.reason === 'sem_blocos' ? 'sem bloco' : 'sem serviço',
        activity.items.map(i => `${i.itemName} (${SUPPLY_KIND_TAGS[i.kind]})`).join(', ') || '—',
      ],
    })),
  };
}

const COUNTS: { situation: SupplySituation; label: string; hint: string }[] = [
  { situation: 'atrasada', label: 'Atrasadas', hint: 'o começar até já passou' },
  { situation: 'urgente', label: 'Começar em até 30 dias', hint: 'dias corridos a partir de hoje' },
  { situation: 'proximos_90', label: 'Próximos 90 dias', hint: 'de 31 a 90 dias' },
  { situation: 'programada', label: 'Programadas', hint: 'mais adiante' },
  { situation: 'andamento', label: 'Em andamento', hint: 'etapa dentro do prazo' },
  { situation: 'contratada', label: 'Contratadas', hint: 'contratada ou entregue' },
  { situation: 'sem_data', label: 'Sem data', hint: 'falta atividade na Linha de Balanço' },
];

/** O texto do que ficou fora do recorte, para a descrição do quadro. */
export function supplyPanelScope(view: SupplyPanelView): string {
  const out = [
    view.started ? `${plural(view.started, 'contratação', 'contratações')} com o serviço já iniciado` : '',
    view.labor ? `${plural(view.labor, 'contratação', 'contratações')} de mão de obra` : '',
  ].filter(Boolean);
  return out.length ? ` Ficam fora, como na aba: ${out.join(' e ')}.` : '';
}

export function SupplyPanel({
  data,
  variant,
  ctx,
  supplyHref,
}: {
  data: SupplyPanelView;
  variant: Variant;
  ctx: ExtrasPanelContext;
  /** O link da aba Suprimentos do Dashboard geral, para quem tem o módulo. */
  supplyHref?: string;
}) {
  const paper = variant === 'paper';
  const s = data.summary;
  const next = supplyNextTable(data.next);
  const missing = supplyMissingTable(data.missing);
  const cut = (table: GridTable, gender: 'f' | 'm') =>
    paper ? (
      <>
        <Grid table={table} rows={table.rows.slice(0, SUPPLY_PANEL_PAPER_ROWS)} />
        {table.rows.length > SUPPLY_PANEL_PAPER_ROWS && (
          <p className="dsh-empty">E mais {table.rows.length - SUPPLY_PANEL_PAPER_ROWS} nas listas completas, no fim do PDF.</p>
        )}
      </>
    ) : (
      <ScreenTable table={table} gender={gender} />
    );
  const lobHref = workPath(data.workId, 'longo-prazo');
  const names = data.missing.slice(0, SUPPLY_PANEL_MISSING_NAMES).map(a => a.name);
  return (
    <Frame
      variant={variant}
      title="Suprimentos da obra"
      desc={`Cronograma de suprimentos, retrato de hoje (${formatDate(data.today)}): as contratações de material e equipamento da obra, com o começar até contado da Linha de Balanço lida agora (não segue o período nem os filtros).${supplyPanelScope(data)}`}
      columns="wide"
      more={
        <div style={{ gridColumn: '1 / -1', minWidth: 0 }}>
          <Block
            title={`Próximas contratações · ${plural(data.next.length, 'a fazer ou em andamento', 'a fazer ou em andamento')}`}
            desc="Atrasadas e de até 30 dias primeiro. Etapa = a registrada pelo Suprimentos, com o responsável e a próxima ação."
          >
            {data.next.length ? cut(next, 'f') : <p className="dsh-empty">Nenhuma contratação a fazer com data.</p>}
          </Block>
        </div>
      }
      moreColumns="wide"
      paperColumns={2}
      ctx={ctx}
    >
      <Block
        title={`Contratações · ${plural(s.total, 'contratação', 'contratações')}`}
        desc="Mesma conta e mesmo recorte da aba Suprimentos do Dashboard geral."
      >
        <div className={`dsh-mini${paper ? ' compact' : ''}`}>
          {COUNTS.map(c => (
            <Mini
              key={c.situation}
              label={c.label}
              value={s.bySituation[c.situation]}
              tone={s.bySituation[c.situation] > 0 ? SITUATION_TONE[c.situation] : undefined}
              hint={c.hint}
            />
          ))}
        </div>
        {!paper && supplyHref && (
          <p className="dsh-empty">
            <Link href={supplyHref}>Abrir a aba Suprimentos desta obra →</Link>
          </p>
        )}
      </Block>
      <Block
        title="Macrofluxo padrão na Linha de Balanço"
        desc="Atividades padrão sem serviço ligado ou sem bloco lançado: as contratações que dependem delas ficam sem data."
      >
        {data.missing.length ? (
          <>
            <p className="dsh-empty">
              <b className="t-warn">{plural(data.missing.length, 'atividade falta', 'atividades faltam')}</b> na Linha de Balanço
              {data.undated ? ` (${plural(data.undated, 'contratação sem data', 'contratações sem data')})` : ''}: {names.join(', ')}
              {data.missing.length > names.length ? ` e mais ${data.missing.length - names.length}` : ''}.
            </p>
            {paper && cut(missing, 'f')}
          </>
        ) : (
          <p className="dsh-empty">Nenhuma atividade do macrofluxo padrão faltando na Linha de Balanço.</p>
        )}
        {data.calendarMissing && (
          <p className="dsh-empty">Sem calendário gravado na Linha de Balanço: a conta usa segunda a sexta, sem feriados.</p>
        )}
        {!paper && (
          <p className="dsh-empty">
            <Link href={lobHref}>Abrir a Linha de Balanço (aba 1.1) →</Link>
          </p>
        )}
      </Block>
    </Frame>
  );
}

/** As listas inteiras para as folhas "Suprimentos da obra · listas completas" do PDF: só as que passam do que a folha
 * do quadro mostra (`SUPPLY_PANEL_PAPER_ROWS`). */
export function supplyDetailItems(data: SupplyPanelView): DetailItem[] {
  const items: DetailItem[] = [];
  const next = supplyNextTable(data.next);
  const missing = supplyMissingTable(data.missing);
  if (next.rows.length > SUPPLY_PANEL_PAPER_ROWS)
    items.push({
      kind: 'table',
      key: 'suprimentos-proximas',
      title: `Suprimentos · ${plural(next.rows.length, 'contratação a fazer ou em andamento', 'contratações a fazer ou em andamento')}`,
      desc: 'Todas, das atrasadas e de até 30 dias para as mais adiante, com a etapa registrada.',
      table: next,
    });
  if (missing.rows.length > SUPPLY_PANEL_PAPER_ROWS)
    items.push({
      kind: 'table',
      key: 'suprimentos-faltas',
      title: `Suprimentos · ${plural(missing.rows.length, 'atividade padrão faltando', 'atividades padrão faltando')} na Linha de Balanço`,
      desc: 'Atividades do macrofluxo padrão sem serviço ligado ou sem bloco lançado, com os insumos que ficam sem data.',
      table: missing,
    });
  return items;
}

/** O quadro inteiro na tela da aba 0, com o mesmo cabeçalho dos outros: nome, a linha de resumo e o link. Sem quadro
 * para quem não pode ler o cronograma da obra, sem a migração e na obra fora do cronograma. */
export function SupplyModule({ workId, state, ctx }: { workId: string; state: PanelState<SupplyPanelView>; ctx: ExtrasPanelContext }) {
  const developer = useDeveloper();
  const modules = useModules();
  if (state.status === 'absent') return null;
  const data = state.status === 'ready' ? state.data : undefined;
  const supplyHref = hasSectionAccess('compras', { developer, modules })
    ? supplyPath({ ...DEFAULT_SUPPLY_PARAMS, works: [workId] })
    : undefined;
  const subtitle = data
    ? [
        plural(data.summary.bySituation.atrasada, 'atrasada', 'atrasadas'),
        `${data.summary.bySituation.urgente} em até 30 dias`,
        ...(data.missing.length ? [plural(data.missing.length, 'atividade faltando', 'atividades faltando')] : []),
      ].join(' · ')
    : '';
  return (
    <section className="dsh-mod" aria-labelledby="dash-suprimentos" data-tour="painel-suprimentos">
      <div className="dsh-mod-h">
        <h3 id="dash-suprimentos">
          Suprimentos da obra
          {subtitle && <span className="sub">{subtitle}</span>}
        </h3>
        {supplyHref ? (
          <Link href={supplyHref}>Abrir Suprimentos →</Link>
        ) : (
          <Link href={workPath(workId, 'longo-prazo')}>Abrir aba 1.1 →</Link>
        )}
      </div>
      {state.status === 'loading' && (
        <div className="dsh-mod-b unavailable" role="status">
          Carregando…
        </div>
      )}
      {state.status === 'error' && (
        <div className="dsh-mod-b unavailable" role="alert">
          Quadro indisponível no momento: {state.message}
        </div>
      )}
      {data && <SupplyPanel data={data} variant="screen" ctx={ctx} supplyHref={supplyHref} />}
    </section>
  );
}
