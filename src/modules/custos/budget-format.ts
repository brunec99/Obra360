import { COST_RULES, type CostBudgetItemLink, type CostBudgetNode, type CostBudgetTree } from '@/domain/cost-control-types';
import { percent, plural, type CostTone } from './cost-format';

/** Visão "Por linha do orçamento" da aba 2.1 (V1.40.1, 19/12/2026): textos, filtros e linhas da árvore da EAP do
 * orçamento. Funções puras, para a tela, o PDF e o teste usarem as mesmas. */

/** As duas visões da tabela principal (regra 1) e onde a escolha fica guardada no navegador. */
export type CostTableView = 'pacote' | 'orcamento';
export const COST_VIEW_STORAGE_KEY = 'obra360.custos.visao';
export const COST_VIEW_LABEL: Record<CostTableView, string> = { pacote: 'Por pacote', orcamento: 'Por linha do orçamento' };
export const parseCostView = (value: string | null | undefined): CostTableView => (value === 'orcamento' ? 'orcamento' : 'pacote');

const MINUS = '−';

/** % físico ou % financeiro: "6,4%", "0%", "—" sem valor. */
export const percentOrDash = (fraction: number | null) => (fraction === null ? '—' : percent(fraction));

/** Diferença entre o % financeiro e o % físico, em pontos percentuais: "+12,5 p.p.", "−3,0 p.p.", "0 p.p.", "—". */
export function gapText(gap: number | null): string {
  if (gap === null) return '—';
  const points = Math.round(gap * 1000) / 10;
  if (points === 0) return '0 p.p.';
  const text = Math.abs(points).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${points > 0 ? '+' : MINUS}${text} p.p.`;
}

/** Cor da diferença: gasto mais de 5 pontos à frente do executado em vermelho; mais de 5 pontos atrás, em verde (a mesma
 * leitura do IDC acima de 1); no meio, sem cor. */
export function gapTone(gap: number | null): CostTone {
  if (gap === null) return 'neutral';
  if (gap > COST_RULES.gapTolerance) return 'bad';
  if (gap < -COST_RULES.gapTolerance) return 'good';
  return 'neutral';
}

/** Coluna Pacote do item (regra 5). */
export function linkLabel(link: CostBudgetItemLink | undefined): string {
  if (!link) return '';
  if (link.kind === 'indireto') return `Indireto (${plural(link.count, 'pacote', 'pacotes')})`;
  if (link.kind === 'fora') return 'Fora dos pacotes';
  if (link.kind === 'sem-pacote') return 'Sem pacote';
  const names = link.packages.map(p => p.name);
  return names.length <= 2 ? names.join(', ') : `${names[0]} + ${names.length - 1}`;
}

/** Código mostrado na linha: o da EAP sem a unidade ("02.001.002.001"), a unidade como "UC5", nada em "Sem linha". */
export function nodeCode(node: Pick<CostBudgetNode, 'kind' | 'code'>): string {
  if (node.kind === 'unidade' || node.kind === 'sem-linha') return node.code;
  // No "Sem linha no orçamento" o item leva a unidade, que não está acima dele na árvore.
  return node.code.replace(/^UC\d+ /, '');
}

/** Texto da linha: código e nome; o grupo sem nome (leitura de antes da V1.40.1) fica só com o código. */
export const nodeLabel = (node: Pick<CostBudgetNode, 'kind' | 'code' | 'description'>) =>
  [nodeCode(node), node.description].filter(Boolean).join(' ');

// ─── Linhas e filtros ───────────────────────────────────────────────────────────

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

export interface BudgetFilter {
  /** Busca por código ou descrição (sem acento, sem caixa). */
  query: string;
  /** Só itens com realizado ou comprometido. */
  withSpend: boolean;
  /** Só itens acima do orçado. */
  overOnly: boolean;
}
export const NO_FILTER: BudgetFilter = { query: '', withSpend: false, overOnly: false };
export const hasFilter = (filter: BudgetFilter) => !!plain(filter.query) || filter.withSpend || filter.overOnly;

const itemPasses = (node: CostBudgetNode, filter: BudgetFilter) =>
  (!filter.withSpend || node.actual !== 0 || node.committed !== 0) && (!filter.overOnly || node.overBudget);

/** A árvore com o filtro (regra 7): ficam os itens que passam nos filtros e cuja linha, ou um grupo acima dela, casa com
 * a busca; os grupos ficam quando têm algo embaixo. Os números dos grupos continuam os do grupo inteiro. */
export function filterBudgetTree(nodes: readonly CostBudgetNode[], filter: BudgetFilter): { nodes: CostBudgetNode[]; items: number } {
  const query = plain(filter.query);
  let items = 0;
  const matches = (node: CostBudgetNode) =>
    !query || plain(node.code).includes(query) || plain(nodeCode(node)).includes(query) || plain(node.description).includes(query);
  const walk = (node: CostBudgetNode, inherited: boolean): CostBudgetNode | null => {
    const hit = inherited || matches(node);
    if (node.kind === 'item') {
      if (!hit || !itemPasses(node, filter)) return null;
      items += 1;
      return node;
    }
    const children = (node.children ?? []).map(child => walk(child, hit)).filter((child): child is CostBudgetNode => child !== null);
    return children.length ? { ...node, children } : null;
  };
  const kept = nodes.map(node => walk(node, false)).filter((node): node is CostBudgetNode => node !== null);
  return { nodes: kept, items };
}

/** Uma linha da tabela, na ordem da árvore aberta. */
export interface BudgetRow {
  node: CostBudgetNode;
  hasChildren: boolean;
  open: boolean;
}

/** As linhas visíveis: um grupo mostra os filhos quando está aberto (`isOpen`). */
export function visibleRows(nodes: readonly CostBudgetNode[], isOpen: (key: string) => boolean): BudgetRow[] {
  const rows: BudgetRow[] = [];
  const walk = (node: CostBudgetNode) => {
    const hasChildren = !!node.children?.length;
    const open = hasChildren && isOpen(node.key);
    rows.push({ node, hasChildren, open });
    if (open) node.children!.forEach(walk);
  };
  nodes.forEach(walk);
  return rows;
}

/** "Abrir até": os grupos a abrir para mostrar as linhas até o nível pedido (0 = só as unidades, 1 = o primeiro nível
 * da EAP…; `Infinity` = tudo, até os itens). */
export function keysToLevel(nodes: readonly CostBudgetNode[], level: number): Set<string> {
  const keys = new Set<string>();
  const walk = (node: CostBudgetNode) => {
    if (!node.children?.length || node.level >= level) return;
    keys.add(node.key);
    node.children.forEach(walk);
  };
  nodes.forEach(walk);
  return keys;
}

/** Opções do "Abrir até". */
export const OPEN_LEVELS: { value: number; label: string }[] = [
  { value: 0, label: 'Unidades construtivas' },
  { value: 1, label: 'Nível 1' },
  { value: 2, label: 'Nível 2' },
  { value: 3, label: 'Nível 3' },
  { value: Number.POSITIVE_INFINITY, label: 'Tudo (itens)' },
];

/** Linhas do PDF na visão por orçamento (regra 9): cada unidade construtiva, o primeiro nível dela e os itens acima do
 * orçado, com o caminho de grupos do item ("02 SUPRAESTRUTURA › 02.001 MATERIAIS"). */
export interface BudgetPrintRow {
  node: CostBudgetNode;
  role: 'unidade' | 'nivel1' | 'acima';
  /** Só nos itens acima do orçado: os grupos entre a unidade e o item. */
  path: string;
}
export function budgetPrintRows(tree: Pick<CostBudgetTree, 'nodes'>): BudgetPrintRow[] {
  const rows: BudgetPrintRow[] = [];
  for (const unit of tree.nodes) {
    rows.push({ node: unit, role: 'unidade', path: '' });
    for (const child of unit.children ?? []) if (child.kind !== 'item') rows.push({ node: child, role: 'nivel1', path: '' });
    const over: BudgetPrintRow[] = [];
    const walk = (node: CostBudgetNode, trail: string[]) => {
      if (node.kind === 'item') {
        if (node.overBudget) over.push({ node, role: 'acima', path: trail.join(' › ') });
        return;
      }
      node.children?.forEach(child => walk(child, node === unit ? trail : [...trail, nodeLabel(node)]));
    };
    walk(unit, []);
    rows.push(...over.sort((a, b) => a.node.balance - b.node.balance));
  }
  return rows;
}
