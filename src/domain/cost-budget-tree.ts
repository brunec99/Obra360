/** Visão "Por linha do orçamento" do Controle de custos (aba 2.1, V1.40.1, 19/12/2026). Tudo puro: recebe a leitura do
 * Sienge, a data de corte e, por item, como ele cai na ligação com a Linha de Balanço (`routing`, montado em
 * `cost-control.ts`), e devolve a árvore da EAP do orçamento com o dinheiro em cada linha. As regras numeradas estão
 * em `cost-control-types.ts`; aqui fica como cada coluna vira conta:
 *
 *   orçado            = a folha do orçamento ATUAL do Sienge (item com orçado zero e com lançamento entra com zero).
 *   realizado         = títulos apropriados ao item, emitidos até hoje; o realizado até o corte entra no % financeiro
 *                       e na tendência (sem medição fechada, é o até hoje).
 *   comprometido      = saldo das previsões financeiras apropriadas ao item.
 *   saldo             = orçado − realizado − comprometido.
 *   % físico          = item ligado a pacotes: média do % medido de cada pacote na data de corte, pesada pela fração do
 *                       item que cada um recebe; item indireto: o avanço físico da obra (agregado ÷ orçado dos pacotes
 *                       diretos); item fora dos pacotes ou sem pacote: sem % físico. Grupo e unidade: média dos itens
 *                       com % físico, pesada pelo orçado deles.
 *   % financeiro      = realizado até o corte ÷ orçado.
 *   diferença         = % financeiro − % físico (positivo = gastou à frente do que executou).
 *   tendência         = a mesma regra dos pacotes, com o % físico do item: 10% ou mais → realizado até o corte ÷
 *                       % físico; 99,9% ou mais → realizado + comprometido; abaixo de 10%, sem medição ou sem realizado
 *                       até o corte → o maior entre orçado e realizado + comprometido. Grupo e unidade: soma dos filhos.
 *
 * A soma das tendências das linhas não precisa bater com a do cartão: lá os indiretos vão pelo tempo e cada pacote é
 * uma conta só; aqui cada linha tem a sua.
 *
 * Dinheiro somado sem arredondar e arredondado a centavos só na saída, em cada linha. */
import {
  COST_RULES,
  type CostAppropriation,
  type CostBudgetItemLink,
  type CostBudgetNode,
  type CostBudgetTree,
  type CostDocumentShare,
  type CostReading,
  type CostTrendRule,
} from './cost-control-types';
import type { LocalDate } from './lob';
import { compareWbs, siengeCode } from './sienge-budget';

/** Meio centavo: abaixo disso o valor é zero (sobra de ponto flutuante). */
const HALF_CENT = 0.005;
const money = (value: number) => {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
};
/** Fração com seis casas (as porcentagens da tela têm uma). */
const fraction6 = (value: number) => Math.round(value * 1e6) / 1e6;
const normalizeCode = (code: string | undefined | null) => (code ?? '').replace(/\s+/g, ' ').trim();

/** Regra 4 da tendência (a dos pacotes), com o % medido (0 a 1) na data de corte. Serve ao pacote e à linha do
 * orçamento. */
export function costTrend(
  m: { budget: number; actual: number; actualAtCut: number; committed: number },
  measured: number,
): { rule: CostTrendRule; forecast: number } {
  const contracted = m.actual + m.committed;
  if (measured >= COST_RULES.doneMin) return { rule: 'concluido', forecast: contracted };
  if (measured >= COST_RULES.measuredMin) {
    // Sem realizado até o corte a divisão daria zero (o gasto ainda não foi emitido): cai no mesmo piso do pouco medido.
    if (m.actualAtCut <= 0) return { rule: 'medido-sem-realizado', forecast: Math.max(m.budget, contracted) };
    return { rule: 'medido', forecast: m.actualAtCut / measured };
  }
  return { rule: measured > 0 ? 'pouco-medido' : 'sem-medicao', forecast: Math.max(m.budget, contracted) };
}

/** Regra 3: realizado + comprometido passa do orçado com a folga de 5% (sem orçado, qualquer valor). */
export const isOverBudget = (m: { budget: number; actual: number; committed: number }) =>
  m.actual + m.committed > m.budget * (1 + COST_RULES.committedTolerance) + HALF_CENT;

/** Saldo do comprometido (20/12/2026, regra do usuário): comprometido − realizado até hoje, só quando passa de zero.
 * Zero ou menos devolve nulo, e a tela, o PDF, o e-mail e a Claudia mostram "—". Cada linha (pacote, item, grupo, total)
 * faz a conta com os próprios números: o total não é a soma das linhas, porque as linhas com "—" não abatem as outras.
 * O comprometido do sistema já é o saldo líquido das previsões (a parte que virou título saiu); a conta é a pedida. */
export function committedBalance(m: { actual: number; committed: number }): number | null {
  const value = money(m.committed - m.actual);
  return value > 0 ? value : null;
}

/** Como um item cai na ligação: o rótulo da coluna Pacote e o % físico (nulo quando nada mede o item). */
export interface CostBudgetRouting {
  link: CostBudgetItemLink;
  physical: number | null;
}

interface ItemAcc {
  sheetId: number;
  wbsCode: string;
  code: string;
  description: string;
  budget: number;
  actual: number;
  actualAtCut: number;
  committed: number;
  documents: Map<string, CostDocumentShare>;
}

/** Nó em montagem: valores sem arredondar e as somas do % físico (orçado × físico e orçado com físico). */
interface Draft {
  key: string;
  kind: CostBudgetNode['kind'];
  code: string;
  wbsCode: string;
  description: string;
  budget: number;
  actual: number;
  actualAtCut: number;
  committed: number;
  forecast: number;
  earned: number;
  measuredBudget: number;
  physical: number | null;
  rule?: CostTrendRule;
  link?: CostBudgetItemLink;
  documents?: CostDocumentShare[];
  children: Map<string, Draft>;
}

const draft = (key: string, kind: Draft['kind'], code: string, wbsCode: string, description: string): Draft => ({
  key,
  kind,
  code,
  wbsCode,
  description,
  budget: 0,
  actual: 0,
  actualAtCut: 0,
  committed: 0,
  forecast: 0,
  earned: 0,
  measuredBudget: 0,
  physical: null,
  children: new Map(),
});

function childOf(parent: Draft, key: string, make: () => Draft): Draft {
  let child = parent.children.get(key);
  if (!child) parent.children.set(key, (child = make()));
  return child;
}

/** Soma os filhos no grupo (de baixo para cima) e tira os itens que arredondam a zero e os grupos vazios. */
function rollUp(node: Draft): boolean {
  if (node.kind === 'item') return money(node.budget) !== 0 || money(node.actual) !== 0 || money(node.committed) !== 0;
  for (const [key, child] of node.children) if (!rollUp(child)) node.children.delete(key);
  for (const child of node.children.values()) {
    node.budget += child.budget;
    node.actual += child.actual;
    node.actualAtCut += child.actualAtCut;
    node.committed += child.committed;
    node.forecast += child.forecast;
    node.earned += child.earned;
    node.measuredBudget += child.measuredBudget;
  }
  node.physical = node.measuredBudget > 0 ? fraction6(node.earned / node.measuredBudget) : null;
  return node.children.size > 0;
}

/** Ordem da EAP; entre grupo e item do mesmo código, o grupo antes; "Sem linha no orçamento" sempre por último. */
const byWbs = (a: Draft, b: Draft) =>
  Number(a.kind === 'sem-linha') - Number(b.kind === 'sem-linha') ||
  compareWbs(a.wbsCode, b.wbsCode) ||
  Number(a.kind === 'item') - Number(b.kind === 'item') ||
  a.code.localeCompare(b.code);

function finish(node: Draft, level: number, counter: { items: number; over: number }): CostBudgetNode {
  const budget = money(node.budget);
  const actual = money(node.actual);
  const committed = money(node.committed);
  const actualAtCut = money(node.actualAtCut);
  const forecast = money(node.forecast);
  const financial = node.budget > 0 ? fraction6(node.actualAtCut / node.budget) : null;
  const overBudget = isOverBudget(node);
  if (node.kind === 'item') {
    counter.items += 1;
    if (overBudget) counter.over += 1;
  }
  return {
    key: node.key,
    kind: node.kind,
    level,
    code: node.code,
    description: node.description,
    budget,
    actualAtCut,
    actual,
    committed,
    balance: money(node.budget - node.actual - node.committed),
    physical: node.physical,
    financial,
    gap: financial !== null && node.physical !== null ? fraction6(financial - node.physical) : null,
    forecast,
    variance: money(node.forecast - node.budget),
    overBudget,
    ...(node.rule ? { rule: node.rule } : {}),
    ...(node.link ? { link: node.link } : {}),
    ...(node.documents ? { documents: node.documents } : {}),
    ...(node.kind !== 'item' ? { children: [...node.children.values()].sort(byWbs).map(child => finish(child, level + 1, counter)) } : {}),
  };
}

function documentsOf(acc: ItemAcc): CostDocumentShare[] {
  return [...acc.documents.values()]
    .map(d => ({ ...d, amount: money(d.amount) }))
    .filter(d => d.amount !== 0)
    .sort((a, b) => b.amount - a.amount || b.date.localeCompare(a.date) || a.document.localeCompare(b.document));
}

function addDocument(acc: ItemAcc, a: CostAppropriation) {
  const key = `${a.kind}|${a.document}|${a.creditor}|${a.date}`;
  const doc = acc.documents.get(key);
  if (doc) doc.amount += a.amount;
  else
    acc.documents.set(key, {
      kind: a.kind,
      document: a.document,
      documentName: a.documentName,
      creditor: a.creditor,
      date: a.date,
      amount: a.amount,
    });
}

const SEM_LINHA = 'sem-linha';

/** A árvore da EAP do orçamento com o dinheiro da leitura. Unidades construtivas na ordem do número; grupos e itens na
 * ordem do código. Sem os nomes dos grupos (leitura de antes da V1.40.1), cada prefixo do código vira um grupo sem nome;
 * com eles, só os agrupadores que o Sienge tem. Lançamento numa unidade construtiva que não está no orçamento vai para
 * "Sem linha no orçamento". */
export function costBudgetTree(input: {
  reading: CostReading;
  cutDate: LocalDate | null;
  workPhysical: number | null;
  routing: (sheetId: number, wbsCode: string) => CostBudgetRouting;
}): CostBudgetTree {
  const { reading, cutDate, workPhysical, routing } = input;
  const sheetNames = new Map((reading.sheets ?? []).map(s => [s.id, s.description]));
  const named = (reading.groups?.length ?? 0) > 0;
  const groupNames = new Map((reading.groups ?? []).map(g => [siengeCode(g.sheetId, normalizeCode(g.wbsCode)), g.description]));
  const sheets = new Set<number>([...sheetNames.keys(), ...reading.budget.map(line => line.sheetId)]);

  // Itens do Sienge (folhas), pelo código com a unidade construtiva.
  const items = new Map<string, ItemAcc>();
  const itemOf = (sheetId: number, wbsCode: string, description: string) => {
    const wbs = normalizeCode(wbsCode);
    const code = siengeCode(sheetId, wbs);
    let acc = items.get(code);
    if (!acc)
      items.set(
        code,
        (acc = { sheetId, wbsCode: wbs, code, description, budget: 0, actual: 0, actualAtCut: 0, committed: 0, documents: new Map() }),
      );
    else if (!acc.description && description) acc.description = description;
    return acc;
  };
  for (const line of reading.budget) itemOf(line.sheetId, line.wbsCode, line.description).budget += line.amount;
  for (const a of reading.appropriations) {
    const acc = itemOf(a.sheetId, a.wbsCode, a.itemName);
    if (a.kind === 'realizado') {
      acc.actual += a.amount;
      if (!cutDate || a.date <= cutDate) acc.actualAtCut += a.amount;
    } else acc.committed += a.amount;
    addDocument(acc, a);
  }

  const root = draft('total', 'unidade', '', '', 'Total');
  for (const acc of items.values()) {
    let parent: Draft;
    if (!sheets.has(acc.sheetId)) parent = childOf(root, SEM_LINHA, () => draft(SEM_LINHA, 'sem-linha', '', '', 'Sem linha no orçamento'));
    else {
      parent = childOf(root, `UC${acc.sheetId}`, () =>
        draft(
          `UC${acc.sheetId}`,
          'unidade',
          `UC${acc.sheetId}`,
          String(acc.sheetId),
          sheetNames.get(acc.sheetId) ?? `Unidade construtiva ${acc.sheetId}`,
        ),
      );
      const parts = acc.wbsCode.split('.');
      for (let depth = 1; depth < parts.length; depth++) {
        const wbs = parts.slice(0, depth).join('.');
        const code = siengeCode(acc.sheetId, wbs);
        if (named && !groupNames.has(code)) continue;
        parent = childOf(parent, code, () => draft(code, 'grupo', code, wbs, groupNames.get(code) ?? ''));
      }
    }
    const { link, physical } = routing(acc.sheetId, acc.wbsCode);
    const measured = cutDate ? physical : null;
    const { rule, forecast } = costTrend(acc, measured ?? 0);
    const node = draft(`item:${acc.code}`, 'item', acc.code, acc.wbsCode, acc.description);
    Object.assign(node, {
      budget: acc.budget,
      actual: acc.actual,
      actualAtCut: acc.actualAtCut,
      committed: acc.committed,
      forecast,
      physical: measured === null ? null : fraction6(measured),
      earned: measured !== null && acc.budget > 0 ? acc.budget * measured : 0,
      measuredBudget: measured !== null && acc.budget > 0 ? acc.budget : 0,
      rule,
      link,
      documents: documentsOf(acc),
    });
    parent.children.set(node.key, node);
  }

  rollUp(root);
  const counter = { items: 0, over: 0 };
  const total = finish(root, -1, counter);
  const { children, ...totalRow } = total;
  return {
    nodes: children ?? [],
    total: { ...totalRow, level: 0 },
    overBudgetItems: counter.over,
    itemCount: counter.items,
    named,
    workPhysical: cutDate ? workPhysical : null,
  };
}

/** Árvore vazia (sem leitura do Sienge). */
export function emptyBudgetTree(): CostBudgetTree {
  return {
    nodes: [],
    total: {
      key: 'total',
      kind: 'unidade',
      level: 0,
      code: '',
      description: 'Total',
      budget: 0,
      actualAtCut: 0,
      actual: 0,
      committed: 0,
      balance: 0,
      physical: null,
      financial: null,
      gap: null,
      forecast: 0,
      variance: 0,
      overBudget: false,
    },
    overBudgetItems: 0,
    itemCount: 0,
    named: false,
    workPhysical: null,
  };
}

/** Os itens acima do orçado da árvore inteira, do saldo mais negativo ao menos (Claudia, e-mail, PDF). */
export function overBudgetItemNodes(nodes: readonly CostBudgetNode[]): CostBudgetNode[] {
  const out: CostBudgetNode[] = [];
  const walk = (node: CostBudgetNode) => {
    if (node.kind === 'item') {
      if (node.overBudget) out.push(node);
    } else node.children?.forEach(walk);
  };
  nodes.forEach(walk);
  return out.sort((a, b) => a.balance - b.balance || a.code.localeCompare(b.code));
}
