'use client';
import { Fragment, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import { COST_TREND_RULE_LABEL } from '@/domain/cost-control';
import type { CostBudgetNode, CostControlReport } from '@/domain/cost-control-types';
import type { LocalDate } from '@/domain/lob';
import { Callout } from '@/modules/planejamento/ui';
import { formatDate } from '@/shared/format';
import {
  filterBudgetTree,
  gapText,
  gapTone,
  hasFilter,
  keysToLevel,
  linkLabel,
  nodeCode,
  NO_FILTER,
  OPEN_LEVELS,
  percentOrDash,
  visibleRows,
  type BudgetFilter,
} from './budget-format';
import { balanceThousands, percent, plural, signedThousands, thousands, trendBasis, TREND_BASIS_LABEL, varianceTone } from './cost-format';
import { COMMITTED_BALANCE_HINT, DocumentsTable, FOOT, FOOT_NUM, SUB, TableBox, TD, TD_NUM, TH, TH_NUM, TONE_TEXT } from './cost-ui';

/** Visão "Por linha do orçamento" da aba 2.1 (V1.40.1, 19/12/2026, modelo aprovado com "Aplique"): a árvore da EAP do
 * orçamento do Sienge (unidade construtiva › grupos › item), em R$ mil, com orçado, realizado até hoje, comprometido,
 * saldo, % físico, % financeiro, a diferença entre os dois, tendência e desvio (as quatro últimas pedidas pelo usuário
 * ao aplicar). Abre fechada nas unidades; "Abrir até" abre tudo num nível, o clique no grupo abre ou fecha e o clique no
 * item mostra os documentos do Sienge. Busca e filtros abrem o que acharam. As contas são de
 * `@/domain/cost-budget-tree`; textos e filtros, de `./budget-format`. Em 20/12/2026, o saldo do comprometido
 * (comprometido − realizado até hoje, "—" quando dá zero ou menos), entre o comprometido e o saldo: cada linha, grupo e
 * o total fazem a conta com os próprios números. */

/** Linha, pacote, orçado, realizado, comprometido, saldo do comprometido, saldo, % físico, % financeiro, diferença,
 * tendência, desvio. A coluna nova saiu da linha e do pacote, e a tabela ganhou 100 px de largura mínima. */
const COLUMN_WIDTHS = ['22%', '10%', '7%', '7%', '7%', '7%', '7%', '6%', '6%', '7%', '7.5%', '6.5%'];
const COLUMNS = COLUMN_WIDTHS.length;
/** Recuo de cada nível da árvore. */
const INDENT_PX = 16;

const ROW_TONE: Record<CostBudgetNode['kind'], string> = {
  unidade: 'bg-slate-50 font-semibold text-slate-900',
  'sem-linha': 'bg-amber-50/60 font-semibold text-slate-900',
  grupo: 'font-medium text-slate-800',
  item: 'text-slate-700',
};

function OverChip() {
  return (
    <span
      title="Realizado + comprometido passa do orçado com 5% de folga"
      className="ml-1.5 inline-block whitespace-nowrap rounded-full bg-rose-50 px-2 py-0.5 align-middle text-[11px] font-semibold text-rose-800 ring-1 ring-inset ring-rose-200"
    >
      acima do orçado
    </span>
  );
}

/** De onde veio o % físico da linha (dica da célula e detalhe do item). */
function physicalSource(node: CostBudgetNode, workPhysical: number | null): string {
  if (node.kind !== 'item') return 'Média do % físico dos itens da linha, pesada pelo orçado deles';
  switch (node.link?.kind) {
    case 'indireto':
      return `Indireto: o avanço físico da obra${workPhysical !== null ? ` (${percent(workPhysical)})` : ''}`;
    case 'pacote':
      return node.link.count > 1
        ? 'O % medido dos pacotes que recebem o item, pesado pela fração de cada um'
        : 'O % medido do pacote na data de corte';
    case 'fora':
      return 'Fora dos pacotes: sem medição';
    case 'sem-pacote':
      return 'Sem pacote: a ligação não alcança o item';
    default:
      return '';
  }
}

/** A conta da tendência do item, em uma frase. */
function trendText(node: CostBudgetNode): string {
  if (!node.rule) return '';
  const label = COST_TREND_RULE_LABEL[node.rule];
  if (node.rule === 'medido' && node.physical)
    return `Tendência: realizado até o corte R$ ${thousands(node.actualAtCut)} mil ÷ ${percent(node.physical)} físico = R$ ${thousands(node.forecast)} mil (${label}).`;
  return `Tendência: R$ ${thousands(node.forecast)} mil (${label}).`;
}

function ItemDetail({
  node,
  cutDate,
  workPhysical,
  id,
}: {
  node: CostBudgetNode;
  cutDate: LocalDate | null;
  workPhysical: number | null;
  id: string;
}) {
  return (
    <div id={id} data-tour="custos-orcamento-item" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="text-sm font-bold text-slate-900">
          {nodeCode(node)} {node.description}
        </h3>
        <p className="text-xs text-slate-500">R$ mil · documentos do Sienge apropriados a este item</p>
      </div>
      <ul className="space-y-1 text-[13px] leading-relaxed text-slate-700">
        <li>
          <strong className="font-semibold">Pacote:</strong> {linkLabel(node.link)}
          {node.link?.kind === 'pacote' && node.link.count > 2 ? ` (${node.link.packages.map(p => p.name).join(', ')})` : ''}
        </li>
        <li>
          <strong className="font-semibold">% físico:</strong> {percentOrDash(node.physical)} · {physicalSource(node, workPhysical)}
        </li>
        <li>
          <strong className="font-semibold">% financeiro:</strong> {percentOrDash(node.financial)} (realizado até o corte ÷ orçado) ·
          diferença {gapText(node.gap)}
        </li>
        <li>{trendText(node)}</li>
      </ul>
      <DocumentsTable documents={node.documents ?? []} cutDate={cutDate} label={`Documentos do Sienge de ${nodeCode(node)}`} />
    </div>
  );
}

function NodeRow({
  node,
  hasChildren,
  open,
  detailOpen,
  onToggle,
  cutDate,
  workPhysical,
  tour,
}: {
  node: CostBudgetNode;
  hasChildren: boolean;
  open: boolean;
  detailOpen: boolean;
  onToggle: () => void;
  cutDate: LocalDate | null;
  workPhysical: number | null;
  tour: boolean;
}) {
  const isItem = node.kind === 'item';
  const expanded = isItem ? detailOpen : open;
  const detailId = `custos-linha-${node.key.replace(/[^\w-]/g, '-')}`;
  const tone = varianceTone(node.variance);
  const gap = gapTone(node.gap);
  const single = node.link?.kind === 'pacote' && node.link.count === 1 ? node.link.packages[0] : null;
  const clickable = isItem || hasChildren;
  return (
    <Fragment>
      <tr
        className={`${ROW_TONE[node.kind]} ${clickable ? 'cursor-pointer' : ''} ${detailOpen ? 'bg-brand-50' : 'hover:bg-slate-50'}`}
        onClick={clickable ? onToggle : undefined}
      >
        <th scope="row" className={`${TD} text-left`} style={{ paddingLeft: 10 + node.level * INDENT_PX }}>
          <button
            type="button"
            data-tour={tour ? 'custos-orcamento-linha' : undefined}
            aria-expanded={clickable ? expanded : undefined}
            aria-controls={isItem && detailOpen ? detailId : undefined}
            disabled={!clickable}
            className="flex w-full items-start gap-1.5 rounded text-left font-[inherit] outline-none focus-visible:ring-2 focus-visible:ring-primary-ring disabled:cursor-default"
            onClick={event => {
              event.stopPropagation();
              onToggle();
            }}
          >
            {clickable ? (
              expanded ? (
                <ChevronDown size={14} className="mt-0.5 shrink-0 text-slate-500" aria-hidden />
              ) : (
                <ChevronRight size={14} className="mt-0.5 shrink-0 text-slate-500" aria-hidden />
              )
            ) : (
              <span className="w-3.5 shrink-0" aria-hidden />
            )}
            <span>
              <span className="tabular-nums text-slate-500">{nodeCode(node)}</span> {node.description}
              {node.overBudget && <OverChip />}
              <span className="sr-only">
                {isItem ? (detailOpen ? ': fechar documentos' : ': abrir documentos') : open ? ': fechar grupo' : ': abrir grupo'}
              </span>
            </span>
          </button>
        </th>
        <td className={`${TD} text-xs text-slate-600`}>
          {isItem && (
            <span className="flex items-start gap-1.5">
              {single && <span className="mt-1 size-2 shrink-0 rounded-sm" style={{ background: single.color }} aria-hidden />}
              <span>{linkLabel(node.link)}</span>
            </span>
          )}
        </td>
        <td className={TD_NUM}>{thousands(node.budget)}</td>
        <td className={TD_NUM}>{thousands(node.actual)}</td>
        <td className={TD_NUM}>{thousands(node.committed)}</td>
        <td className={TD_NUM}>{balanceThousands(node)}</td>
        <td className={`${TD_NUM} ${node.balance < -500 ? 'font-semibold text-rose-700' : ''}`}>{thousands(node.balance)}</td>
        <td className={TD_NUM} title={physicalSource(node, workPhysical)}>
          {percentOrDash(node.physical)}
        </td>
        <td className={TD_NUM}>{percentOrDash(node.financial)}</td>
        <td className={`${TD_NUM} ${TONE_TEXT[gap]} ${gap === 'bad' ? 'font-semibold' : ''}`}>{gapText(node.gap)}</td>
        <td className={TD_NUM} title={node.rule ? COST_TREND_RULE_LABEL[node.rule] : 'Soma das tendências das linhas de baixo'}>
          {thousands(node.forecast)}
          {node.rule && (
            <span className={SUB}>
              {trendBasis({ rule: node.rule, budget: node.budget, actual: node.actual, committed: node.committed }) === 'medido' ? (
                <>
                  <span className="text-[14px] leading-none">÷</span> físico
                </>
              ) : (
                TREND_BASIS_LABEL[trendBasis({ rule: node.rule, budget: node.budget, actual: node.actual, committed: node.committed })]
              )}
            </span>
          )}
        </td>
        <td className={`${TD_NUM} ${TONE_TEXT[tone]} ${tone === 'bad' ? 'font-semibold' : ''}`}>{signedThousands(node.variance)}</td>
      </tr>
      {isItem && detailOpen && (
        <tr>
          <td colSpan={COLUMNS} className="border-b border-brand-200 bg-brand-50/50 p-4">
            <ItemDetail node={node} cutDate={cutDate} workPhysical={workPhysical} id={detailId} />
          </td>
        </tr>
      )}
    </Fragment>
  );
}

export function BudgetTable({ report }: { report: CostControlReport }) {
  const tree = report.budgetTree;
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [level, setLevel] = useState(0);
  const [openItem, setOpenItem] = useState<string | null>(null);
  const [filter, setFilter] = useState<BudgetFilter>(NO_FILTER);
  const filtering = hasFilter(filter);
  const filtered = useMemo(() => (filtering ? filterBudgetTree(tree.nodes, filter) : null), [tree.nodes, filter, filtering]);
  const nodes = filtered?.nodes ?? tree.nodes;
  // Com busca ou filtro, tudo o que ficou aparece aberto (regra 7).
  const rows = useMemo(() => visibleRows(nodes, key => filtering || open.has(key)), [nodes, filtering, open]);

  const toggle = (node: CostBudgetNode) => {
    if (node.kind === 'item') {
      setOpenItem(current => (current === node.key ? null : node.key));
      return;
    }
    if (filtering) return;
    setOpen(current => {
      const next = new Set(current);
      if (next.has(node.key)) next.delete(node.key);
      else next.add(node.key);
      return next;
    });
  };
  const openTo = (value: number) => {
    setLevel(value);
    setOpen(keysToLevel(tree.nodes, value));
  };

  const cutText = report.cutDate
    ? `${report.measurementNumber ? `Medição ${report.measurementNumber}` : 'medição'} de ${formatDate(report.cutDate)}`
    : 'sem medição fechada: o físico fica vazio e o financeiro usa o realizado até hoje';
  const total = tree.total;
  const cardForecast = report.totals.forecast;
  const trendDiffers = Math.round(total.forecast / 1000) !== Math.round(cardForecast / 1000);

  return (
    <section data-tour="custos-orcamento" aria-labelledby="custos-orcamento-titulo" className="space-y-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="custos-orcamento-titulo" className="text-lg font-bold text-slate-900">
          Linhas do orçamento (EAP do Sienge)
        </h2>
        <p className="text-xs text-slate-500">
          Valores em R$ mil · {plural(tree.itemCount, 'item', 'itens')} · {plural(tree.overBudgetItems, 'item acima', 'itens acima')} do
          orçado · clique no grupo para abrir, no item para ver os documentos
        </p>
      </div>

      {!tree.named && tree.itemCount > 0 && (
        <Callout tone="info" role="status">
          Os nomes dos grupos da EAP chegam com a próxima leitura do Sienge (esta é de antes da versão 1.40.1). Até lá, os grupos aparecem
          só pelo código; os itens já têm o nome.
        </Callout>
      )}

      <div data-tour="custos-orcamento-filtros" className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="relative block w-full max-w-xs">
          <span className="sr-only">Buscar linha do orçamento por código ou descrição</span>
          <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
          <input
            type="search"
            className="field h-10 w-full pl-8 font-normal"
            placeholder="Buscar código ou descrição"
            value={filter.query}
            onChange={event => setFilter(current => ({ ...current, query: event.target.value }))}
          />
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          Abrir até
          <select
            className="field h-10 w-auto py-1 font-normal"
            value={String(level)}
            disabled={filtering}
            onChange={event => openTo(Number(event.target.value))}
          >
            {OPEN_LEVELS.map(option => (
              <option key={option.label} value={String(option.value)}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-h-10 items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            className="size-4"
            checked={filter.withSpend}
            onChange={event => setFilter(current => ({ ...current, withSpend: event.target.checked }))}
          />
          Só com lançamento
        </label>
        <label className="flex min-h-10 items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            className="size-4"
            checked={filter.overOnly}
            onChange={event => setFilter(current => ({ ...current, overOnly: event.target.checked }))}
          />
          Só acima do orçado
        </label>
        {filtering && (
          <span className="text-sm text-slate-500" role="status">
            {filtered && filtered.items > 0
              ? `${plural(filtered.items, 'item encontrado', 'itens encontrados')}`
              : 'Nenhum item encontrado'}
            {' · '}
            <button type="button" className="text-link" onClick={() => setFilter(NO_FILTER)}>
              limpar
            </button>
          </span>
        )}
      </div>

      {tree.itemCount ? (
        <TableBox label="Linhas do orçamento, valores em R$ mil">
          <table className="w-full min-w-[1100px] table-fixed border-separate border-spacing-0 text-[13px]">
            <colgroup>
              {COLUMN_WIDTHS.map((width, index) => (
                <col key={index} style={{ width }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th scope="col" className={TH}>
                  Linha do orçamento
                </th>
                <th scope="col" className={TH}>
                  Pacote
                </th>
                <th scope="col" className={TH_NUM}>
                  Orçado
                </th>
                <th scope="col" className={TH_NUM} title="Títulos emitidos até hoje">
                  Realizado
                </th>
                <th scope="col" className={TH_NUM}>
                  Compro&shy;metido
                </th>
                <th scope="col" className={TH_NUM} title={COMMITTED_BALANCE_HINT}>
                  Saldo do compro&shy;metido
                </th>
                <th scope="col" className={TH_NUM} title="Orçado − realizado − comprometido">
                  Saldo
                </th>
                <th scope="col" className={TH_NUM} title={`% físico executado na ${cutText}`}>
                  % físico
                </th>
                <th scope="col" className={TH_NUM} title="Realizado até o corte ÷ orçado">
                  % finan&shy;ceiro
                </th>
                <th
                  scope="col"
                  className={TH_NUM}
                  title="% financeiro − % físico, em pontos percentuais (positivo = gastou à frente do executado)"
                >
                  Diferença
                </th>
                <th scope="col" className={TH_NUM}>
                  Tendência
                </th>
                <th scope="col" className={TH_NUM} title="Tendência − orçado (positivo = estouro)">
                  Desvio
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ node, hasChildren, open: isOpen }, index) => (
                <NodeRow
                  key={node.key}
                  node={node}
                  hasChildren={hasChildren}
                  open={isOpen}
                  detailOpen={openItem === node.key}
                  onToggle={() => toggle(node)}
                  cutDate={report.cutDate}
                  workPhysical={tree.workPhysical}
                  tour={index === 0}
                />
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={COLUMNS} className={`${TD} text-slate-500`}>
                    Nenhuma linha do orçamento com esse filtro.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" className={`${FOOT} text-left`}>
                  Total do orçamento
                </th>
                <td className={FOOT} />
                <td className={FOOT_NUM}>{thousands(total.budget)}</td>
                <td className={FOOT_NUM}>{thousands(total.actual)}</td>
                <td className={FOOT_NUM}>{thousands(total.committed)}</td>
                <td className={FOOT_NUM}>{balanceThousands(total)}</td>
                <td className={FOOT_NUM}>{thousands(total.balance)}</td>
                <td className={FOOT_NUM}>{percentOrDash(total.physical)}</td>
                <td className={FOOT_NUM}>{percentOrDash(total.financial)}</td>
                <td className={`${FOOT_NUM} ${TONE_TEXT[gapTone(total.gap)]}`}>{gapText(total.gap)}</td>
                <td className={FOOT_NUM}>{thousands(total.forecast)}</td>
                <td className={`${FOOT_NUM} ${TONE_TEXT[varianceTone(total.variance)]}`}>{signedThousands(total.variance)}</td>
              </tr>
            </tfoot>
          </table>
        </TableBox>
      ) : (
        <p className="panel p-5 text-sm leading-6 text-slate-600">A leitura do Sienge não trouxe linhas do orçamento nesta obra.</p>
      )}

      <div className="space-y-1 text-xs leading-5 text-slate-500">
        <p>
          Realizado, saldo do comprometido e saldo até hoje; % financeiro e tendência com o realizado até o corte ({cutText}). % físico do
          item: o medido dos pacotes que o recebem pela ligação da visão Custos; item indireto: o avanço físico da obra
          {tree.workPhysical !== null ? ` (${percent(tree.workPhysical)})` : ''}; fora dos pacotes e sem pacote: sem % físico. Nos grupos, a
          média dos itens pesada pelo orçado.
        </p>
        {trendDiffers && (
          <p>
            A soma das tendências das linhas (R$ {thousands(total.forecast)} mil) é diferente da do cartão (R$ {thousands(cardForecast)}{' '}
            mil): no cartão cada pacote é uma conta só e os indiretos vão pelo tempo; aqui cada linha tem a sua, e a linha ainda sem
            lançamento fica com o orçado.
          </p>
        )}
        {filtering && <p>Com busca ou filtro, os números dos grupos continuam os do grupo inteiro.</p>}
      </div>
    </section>
  );
}
