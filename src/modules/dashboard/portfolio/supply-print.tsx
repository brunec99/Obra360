'use client';
import type { ReactNode } from 'react';
import type { LocalDate } from '@/domain/entities';
import {
  CONTRACT_STEP_LABELS,
  filterSupplyRows,
  SUPPLY_KIND_LABELS,
  SUPPLY_KIND_TAGS,
  SUPPLY_SITUATION_LABELS,
  SUPPLY_SOON_DAYS,
  SUPPLY_TOGETHER_DAYS,
  SUPPLY_URGENT_DAYS,
  summarizeSupply,
  type SupplyPortfolioResponse,
  type SupplyRow,
  type SupplySituation,
  type SupplySummary,
} from '@/domain/supply';
import { formatDate } from '@/shared/format';
import { plural } from '../model';
import { ListTable, paperRowHeights, type ListColumn } from './extras-charts';

/** Folha "SUPRIMENTOS" do PDF do Dashboard geral (cronograma de suprimentos, 15/12/2026, regra 15 do modelo aprovado
 * "Cronograma de suprimentos"): substitui a folha "Compras previstas" da central de compras de 09/12. Só sai para quem
 * tem o módulo Suprimentos (chave `compras`): o PDF lê `GET /api/suprimentos/geral` junto com as outras leituras
 * (`useSupplyForPrint`); 403 ou `available: false` (sem a migração 0078) deixam o PDF sem a folha, e o resto sai
 * normal. Os números são os da aba Suprimentos com os filtros de quem abre a aba sem mexer em nada: material e
 * equipamento (D8), sem "serviço iniciado" (regra 12), contados por `summarizeSupply` sobre `filterSupplyRows`. Com
 * obras escolhidas no PDF, só elas. Conteúdo, em painéis que continuam em quantas folhas precisar (`flowSheets` de
 * `portfolio-print.tsx`, sem cortar nada): os cartões por situação e o "cotar junto"; as contratações a fazer e em
 * andamento, das atrasadas e das de até 30 dias para as programadas; as contratadas; e as sem data, com as atividades
 * que faltam na Linha de Balanço. É um retrato de hoje: a conta lê a Linha de Balanço na hora, não o período do PDF. */

const integer = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const int = (value: number) => integer.format(Math.round(value));
const date = (value: LocalDate | undefined) => (value ? formatDate(value) : '—');
const codeOf = (row: { workCode: string; workName: string }) => row.workCode || row.workName;

export interface SupplyPrintView {
  today: LocalDate;
  /** Os números da folha (`summarizeSupply` sem limite: `next` traz todas as contratações a fazer e em andamento). */
  summary: SupplySummary;
  /** As contratadas (ou entregues), na ordem da lista. */
  contracted: SupplyRow[];
  /** As sem data: alguma atividade que leva o insumo falta (ou está sem bloco) na Linha de Balanço da obra. */
  undated: SupplyRow[];
  /** Fora da conta por padrão (regra 12): o serviço já começou. */
  started: number;
  /** Obras do recorte que entram no cronograma (pelo menos um serviço ligado ao macrofluxo padrão, D7). */
  worksInSchedule: number;
  worksTotal: number;
  /** Obras do recorte fora do cronograma (nenhum serviço ligado) e obras cuja leitura falhou. */
  outside: string[];
  failed: string[];
}

/** O que a folha mostra, a partir da resposta da rota e das obras escolhidas no PDF. A obra cuja leitura falhou não
 * vem em `works` da resposta: o nome sai de `names` (as obras do PDF), senão fica o id. `undefined` sem a migração
 * (`available: false`) ou sem nenhuma contratação no recorte. Puro. */
export function supplyPrintView(
  response: SupplyPortfolioResponse,
  workIds?: ReadonlySet<string>,
  names: Readonly<Record<string, string>> = {},
): SupplyPrintView | undefined {
  if (!response.available) return undefined;
  const ids = workIds?.size ? [...workIds] : undefined;
  const rows = filterSupplyRows(response.rows, ids ? { workIds: ids } : {});
  const started = filterSupplyRows(response.rows, { ...(ids ? { workIds: ids } : {}), includeStarted: true }).filter(
    row => row.situation === 'iniciado',
  ).length;
  if (!rows.length && !started) return undefined;
  const works = response.works.filter(work => !ids || ids.includes(work.workId));
  const failed = response.failedWorks.filter(id => !ids || ids.includes(id)).map(id => names[id] ?? id);
  return {
    today: response.today,
    summary: summarizeSupply(rows, Number.POSITIVE_INFINITY),
    contracted: rows.filter(row => row.situation === 'contratada'),
    undated: rows.filter(row => !row.hasDate),
    started,
    worksInSchedule: works.filter(work => work.status.inSchedule).length,
    worksTotal: works.length,
    outside: works.filter(work => !work.status.inSchedule).map(work => work.name),
    failed,
  };
}

/** Texto à direita da faixa da folha. */
export const supplyAside = (view: SupplyPrintView) =>
  `${view.worksInSchedule} de ${plural(view.worksTotal, 'obra', 'obras')} no cronograma · material e equipamento · retrato de hoje, ${formatDate(view.today)}`;

/** Cor da situação, sempre com o texto junto: atrasada vermelha, até 30 dias âmbar, contratada verde, o resto neutro. */
const SITUATION_TONE: Record<SupplySituation, string> = {
  atrasada: 't-bad',
  urgente: 't-warn',
  proximos_90: '',
  programada: 't-mut',
  andamento: '',
  contratada: 't-good',
  iniciado: 't-mut',
  sem_data: 't-mut',
};

const situationText = (row: SupplyRow) =>
  `${SUPPLY_SITUATION_LABELS[row.situation]}${row.stepDue ? ` · etapa até ${formatDate(row.stepDue)}` : ''}`;
const leadText = (row: SupplyRow) =>
  row.leadDays === undefined
    ? '—'
    : `${int(row.leadDays)} d.u.${row.leadFromWork ? '*' : ''}${row.supplierConfirmed ? '' : ' a confirmar'}`;
const actionText = (row: SupplyRow) => {
  const action = row.contract?.nextAction ?? '';
  const on = row.contract?.nextActionOn;
  return action || on ? `${action}${on ? `${action ? ' ' : ''}(até ${formatDate(on)})` : ''}` : '—';
};
const togetherText = (row: SupplyRow) => row.together.map(other => other.workCode || other.workName).join(' · ');

function ItemCell({ row }: { row: SupplyRow }) {
  return (
    <>
      <span className="t-mut" title={SUPPLY_KIND_LABELS[row.kind]}>
        {SUPPLY_KIND_TAGS[row.kind]}
      </span>{' '}
      {row.itemName}
    </>
  );
}
const muted = (text: string) => (text === '—' ? <span className="t-mut">—</span> : text);

const workColumn: ListColumn<SupplyRow> = {
  label: 'Obra',
  text: true,
  width: 5,
  cell: row => <span title={row.workName}>{codeOf(row)}</span>,
};
const itemColumn = (width: number): ListColumn<SupplyRow> => ({
  label: 'Insumo',
  text: true,
  width,
  measure: row => `${SUPPLY_KIND_TAGS[row.kind]} ${row.itemName}`,
  cell: row => <ItemCell row={row} />,
});
const frontColumn = (width: number): ListColumn<SupplyRow> => ({
  label: 'Frente',
  text: true,
  width,
  hint: 'Etapa da obra, quando o insumo aparece em mais de uma (uma contratação por etapa)',
  measure: row => row.front || '—',
  cell: row => muted(row.front || '—'),
});
const responsibleColumn = (width: number): ListColumn<SupplyRow> => ({
  label: 'Responsável',
  text: true,
  width,
  measure: row => row.contract?.responsible || '—',
  cell: row => muted(row.contract?.responsible || '—'),
});

/** A lista das contratações a fazer e em andamento (e a das contratadas): as colunas da aba Suprimentos. */
export const supplyColumns: ListColumn<SupplyRow>[] = [
  workColumn,
  itemColumn(16),
  frontColumn(8),
  {
    label: 'Começar até',
    text: true,
    width: 7,
    hint: 'Necessidade em obra menos a antecedência total, em dias úteis no calendário da obra',
    cell: row => <b className={row.situation === 'atrasada' ? 't-bad' : undefined}>{date(row.start)}</b>,
  },
  {
    label: 'Necessidade',
    text: true,
    width: 7,
    hint: 'Início do primeiro bloco, na Linha de Balanço, dos serviços que levam o insumo',
    cell: row => date(row.need),
  },
  {
    label: 'Antecedência',
    text: true,
    width: 8,
    hint: 'Dias úteis: fluxo interno (EAP, 1ª alçada, cotação, 2ª alçada, contrato) + fornecedor depois da assinatura. * = prazo do fornecedor próprio da obra; "a confirmar" = prazo do fornecedor ainda não confirmado',
    measure: leadText,
    cell: row => (
      <>
        {row.leadDays === undefined ? '—' : `${int(row.leadDays)} d.u.${row.leadFromWork ? '*' : ''}`}
        {row.leadDays !== undefined && !row.supplierConfirmed && <span className="t-mut"> a confirmar</span>}
      </>
    ),
  },
  {
    label: 'Situação',
    text: true,
    width: 10,
    measure: situationText,
    cell: row => (
      <>
        <span className={SITUATION_TONE[row.situation] || undefined}>{SUPPLY_SITUATION_LABELS[row.situation]}</span>
        {row.stepDue && <span className="t-mut"> · etapa até {formatDate(row.stepDue)}</span>}
      </>
    ),
  },
  {
    label: 'Etapa',
    text: true,
    width: 8,
    measure: row => CONTRACT_STEP_LABELS[row.step],
    cell: row => CONTRACT_STEP_LABELS[row.step],
  },
  responsibleColumn(9),
  { label: 'Próxima ação', text: true, width: 13, measure: actionText, cell: row => muted(actionText(row)) },
  {
    label: 'Cotar junto',
    text: true,
    width: 9,
    hint: `O mesmo insumo em outra obra com "começar até" a até ${SUPPLY_TOGETHER_DAYS} dias corridos`,
    measure: row => togetherText(row) || '—',
    cell: row => (row.together.length ? <b title={row.together.map(o => o.workName).join(', ')}>{togetherText(row)}</b> : muted('—')),
  },
];

/** As contratações sem data: o que falta na Linha de Balanço da obra. */
export const undatedColumns: ListColumn<SupplyRow>[] = [
  workColumn,
  itemColumn(25),
  frontColumn(12),
  {
    label: 'Faltam na Linha de Balanço',
    text: true,
    width: 58,
    hint: 'Atividades do macrofluxo padrão que levam o insumo e a obra não tem (ou tem sem bloco) na Linha de Balanço',
    measure: row => row.missingActivities.map(activity => activity.activityName).join(', ') || '—',
    cell: row => muted(row.missingActivities.map(activity => activity.activityName).join(', ') || '—'),
  },
];

interface SupplyKpi {
  label: string;
  value: number;
  hint: string;
  tone: string;
}
export function supplyKpis(view: SupplyPrintView): SupplyKpi[] {
  const s = view.summary.bySituation;
  const warn = (value: number, tone: string) => (value ? tone : 't-good');
  return [
    {
      label: SUPPLY_SITUATION_LABELS.atrasada,
      value: s.atrasada,
      hint: '"Começar até" passou sem a contratação andar, ou a etapa registrada passou do prazo',
      tone: warn(s.atrasada, 't-bad'),
    },
    {
      label: SUPPLY_SITUATION_LABELS.urgente,
      value: s.urgente,
      hint: `"Começar até" nos próximos ${SUPPLY_URGENT_DAYS} dias corridos`,
      tone: warn(s.urgente, 't-warn'),
    },
    {
      label: SUPPLY_SITUATION_LABELS.proximos_90,
      value: s.proximos_90,
      hint: `"Começar até" de ${SUPPLY_URGENT_DAYS + 1} a ${SUPPLY_SOON_DAYS} dias`,
      tone: '',
    },
    { label: SUPPLY_SITUATION_LABELS.programada, value: s.programada, hint: `Mais de ${SUPPLY_SOON_DAYS} dias`, tone: '' },
    { label: SUPPLY_SITUATION_LABELS.andamento, value: s.andamento, hint: 'Etapa interna registrada (EAP a contrato), no prazo', tone: '' },
    { label: SUPPLY_SITUATION_LABELS.contratada, value: s.contratada, hint: 'Contratada ou entregue', tone: s.contratada ? 't-good' : '' },
    {
      label: SUPPLY_SITUATION_LABELS.sem_data,
      value: s.sem_data,
      hint: 'Falta atividade do macrofluxo na Linha de Balanço',
      tone: s.sem_data ? 't-warn' : 't-good',
    },
    {
      label: 'Cotar junto',
      value: view.summary.together,
      hint: `Mesmo insumo em outra obra, "começar até" a até ${SUPPLY_TOGETHER_DAYS} dias`,
      tone: '',
    },
  ];
}

/** Os oito cartões numa linha só (compactos, como os da folha 1 da aba 0 com mais de seis cartões). */
export function SupplyKpis({ view }: { view: SupplyPrintView }) {
  const kpis = supplyKpis(view);
  return (
    <div className="dsh-kpis kw" style={{ gridTemplateColumns: `repeat(${kpis.length}, minmax(0, 1fr))`, marginTop: 4 }}>
      {kpis.map(kpi => (
        <div key={kpi.label} className="dsh-kpi">
          <div className="l">
            <span>{kpi.label}</span>
          </div>
          <div className={`v ${kpi.tone}`.trim()}>{int(kpi.value)}</div>
          <div className="h">{kpi.hint}</div>
        </div>
      ))}
    </div>
  );
}

/** Um painel da folha, no formato que `flowSheets` (`portfolio-print.tsx`) divide em pedaços e folhas. */
export interface SupplyFlowItem {
  key: string;
  span: 3;
  title: string;
  desc?: string;
  base: number;
  rows: readonly number[];
  render: (from: number, to: number, last: boolean) => ReactNode;
}
/** Largura útil de um painel de largura total e altura do cabeçalho de uma lista, as mesmas de `portfolio-print.tsx`
 * (`FLOW_INNER[3]` e `LIST_HEAD`); a dos cartões foi estimada com folga sobre `styles.ts` (rótulo, número e duas
 * linhas de ajuda em `.kw`). */
const PAPER_INNER = 1025;
const LIST_HEAD = 30;
const KPIS_HEIGHT = 78;

/** Os painéis da folha "SUPRIMENTOS", na ordem: cartões, a fazer e em andamento, contratadas e sem data. Lista vazia
 * não ocupa painel. */
export function supplyFlowItems(view: SupplyPrintView): SupplyFlowItem[] {
  const { summary } = view;
  const scope = [
    view.started
      ? `${plural(view.started, 'contratação com serviço já iniciado fica', 'contratações com serviço já iniciado ficam')} fora`
      : '',
    view.outside.length ? `fora do cronograma (nenhum serviço ligado ao macrofluxo padrão): ${view.outside.join(', ')}` : '',
    view.failed.length ? `leitura falhou em ${view.failed.join(', ')}` : '',
  ].filter(Boolean);
  const items: SupplyFlowItem[] = [
    {
      key: 'supply-kpis',
      span: 3,
      title: `Contratações por situação · ${plural(summary.total, 'contratação', 'contratações')}`,
      desc: `Contratação = obra × insumo (uma por etapa da obra quando o insumo aparece em mais de uma). Necessidade = início do primeiro bloco na Linha de Balanço; "começar até" = necessidade menos a antecedência (fluxo interno + fornecedor), em dias úteis no calendário da obra.${
        scope.length ? ` ${scope.join(' · ')}.` : ''
      }`,
      base: KPIS_HEIGHT,
      rows: [],
      render: () => <SupplyKpis view={view} />,
    },
  ];
  const list = (key: string, title: string, desc: string, rows: SupplyRow[], columns: ListColumn<SupplyRow>[]) => {
    if (!rows.length) return;
    items.push({
      key,
      span: 3,
      title,
      desc,
      base: LIST_HEAD,
      rows: paperRowHeights(columns, rows, PAPER_INNER),
      render: (from, to) => <ListTable caption={title} columns={columns} items={rows.slice(from, to)} rowKey={row => row.key} paper />,
    });
  };
  list(
    'supply-next',
    `A fazer e em andamento · ${plural(summary.next.length, 'contratação', 'contratações')}`,
    'Das atrasadas e das que começam em até 30 dias para as programadas; em cada situação, por "começar até". Etapa, responsável e próxima ação são os registrados na aba Suprimentos.',
    summary.next,
    supplyColumns,
  );
  list(
    'supply-contracted',
    `Contratadas · ${plural(view.contracted.length, 'contratação', 'contratações')}`,
    'Etapa registrada Contratada ou Entregue.',
    view.contracted,
    supplyColumns,
  );
  list(
    'supply-undated',
    `Sem data · ${plural(view.undated.length, 'contratação', 'contratações')}`,
    'O insumo é levado por atividades do macrofluxo padrão que a obra não tem (ou tem sem bloco) na Linha de Balanço: o aviso "Faltam atividades do macrofluxo padrão" da aba 1.1 diz o que lançar.',
    view.undated,
    undatedColumns,
  );
  return items;
}
