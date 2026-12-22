import { formatIdp, idpTone } from '@/domain/lob-performance';
import { pct, signedPoints, type PortfolioModule } from '../model';
import { appropriatedShare, costDeviationTone, loadedBudget, reaisShort, signedReais } from './extras';
import { ppcTone } from './extract';
import type { PillarCell, PillarKey, PortfolioPillars, PortfolioRow, PortfolioTotals, PortfolioWork } from './types';

/** Quadro "Prazo · Custo · Qualidade · SST" do Dashboard geral (01/12/2026, pedido do usuário: "junto a esses pontos,
 * adicione prazo, custo, qualidade e sst"), logo depois dos cartões: uma linha por obra e "Todas", uma coluna por
 * pilar com até três números e o tom. Nada novo se calcula aqui além de escolher os números e o pior tom; as faixas
 * são as que os quadros já usam:
 *
 * - Prazo: PPC do período (80% ou mais bom, abaixo de 70% atenção, abaixo de 60% crítico; 70–79 conta como bom,
 *   como no estado da obra), IDP da Linha de Balanço (1,00 ou mais em dia, 0,90–0,99 atenção, abaixo crítico),
 *   cards vencidos do Quadro de Restrições (atenção, como no estado da obra) e, só quando há, o atraso da entrega
 *   prevista da legalização (atenção, como as atrasadas do Gantt de legalização).
 * - Custo: valor agregado − valor planejado em reais (só com orçamento apropriado aos pacotes e peso por custo) ou a
 *   diferença em pontos entre o % físico real e o planejado no peso vigente; a faixa é a do físico do longo prazo.
 *   Junto, com os reais, a parte do orçamento carregado que está apropriada aos pacotes e o orçamento carregado; sem
 *   os reais (papel consulta), a parte dos pacotes com custo. Em 01/12/2026 nenhuma obra tinha orçamento apropriado
 *   (estava todo nos itens sem pacote), então o pilar mostra o físico, "0% apropriado" e o orçamento carregado.
 * - Qualidade: a terminalidade (pendências em aberto e abertas/resolvidas no período), crítico quando o em aberto
 *   cresceu no período, como o quadro da terminalidade pinta a variação. A FVS ainda não está no Obra 360 e, por pedido do
 *   usuário (01/12/2026), não ganha marcador na tela.
 * - SST: apontamentos em aberto, há mais de 7 dias e com risco de morte (segurança, aba 4.1) e checklists vencidos
 *   hoje (aba 4.2); crítico com qualquer um dos três últimos, como os quadros de origem pintam.
 *
 * Pilar sem nenhum módulo mostrado (sem acesso ou desmarcado) ou sem dado em nenhuma obra fica fora; obra sem dado
 * do pilar mostra "—". Puro. */

type CellTone = PillarCell['tone'];
const RANK: Record<CellTone, number> = { neutral: 0, good: 1, warn: 2, bad: 3 };
const worst = (tones: CellTone[]): CellTone => tones.reduce<CellTone>((a, b) => (RANK[b] > RANK[a] ? b : a), 'neutral');
const integer = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const int = (value: number) => integer.format(Math.round(value));
const plural = (count: number, one: string, many: string) => `${int(count)} ${count === 1 ? one : many}`;
const byName = (a: PortfolioWork, b: PortfolioWork) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true, sensitivity: 'base' });

/** Os módulos de cada pilar: o pilar só aparece com algum deles mostrado. */
export const PILLAR_MODULES: Record<PillarKey, PortfolioModule[]> = {
  prazo: ['curto-prazo', 'balanco', 'restricoes'],
  custo: ['custo'],
  qualidade: ['terminalidade'],
  sst: ['seguranca', 'checklist'],
};
export const PILLAR_LABEL: Record<PillarKey, string> = { prazo: 'Prazo', custo: 'Custo', qualidade: 'Qualidade', sst: 'SST' };
export const PILLAR_KEYS: PillarKey[] = ['prazo', 'custo', 'qualidade', 'sst'];
/** O texto do tom, ao lado da cor. */
export const PILLAR_TONE_LABEL: Record<CellTone, string> = { good: 'em dia', warn: 'atenção', bad: 'crítico', neutral: 'sem faixa' };

interface Piece {
  text: string;
  tone: CellTone;
  title: string;
}
/** O destaque da célula é o primeiro número com o pior tom, para a cor e o número em destaque contarem a mesma
 * história (sem "0 apontamentos em aberto" pintado de crítico por causa dos checklists); os demais seguem na ordem. */
const cellOf = (pieces: Piece[]): PillarCell | undefined => {
  if (!pieces.length) return undefined;
  const tone = worst(pieces.map(piece => piece.tone));
  const lead = Math.max(
    0,
    pieces.findIndex(piece => piece.tone === tone),
  );
  return {
    tone,
    main: pieces[lead].text,
    details: pieces.filter((_, index) => index !== lead).map(piece => piece.text),
    title: pieces.map(piece => piece.title).join('\n'),
  };
};
const ppcPillarTone = (percent: number): CellTone => {
  const tone = ppcTone(percent);
  return tone === 'neutral' ? 'good' : tone;
};

// ─── Prazo ──────────────────────────────────────────────────────────────────────────────────────────────

function prazoOf(row: PortfolioRow, shown: ReadonlySet<PortfolioModule>): PillarCell | undefined {
  const pieces: Piece[] = [];
  const ppc = row.short?.current.percent;
  if (shown.has('curto-prazo') && ppc !== undefined)
    pieces.push({ text: `PPC ${pct(ppc)}`, tone: ppcPillarTone(ppc), title: `PPC do período: ${pct(ppc)}` });
  const idp = row.balance?.lob?.idp;
  if (shown.has('balanco') && idp !== undefined)
    pieces.push({ text: `IDP ${formatIdp(idp)}`, tone: idpTone(idp), title: `IDP da Linha de Balanço: ${formatIdp(idp)}` });
  const cards = row.restrictions;
  if (shown.has('restricoes') && cards)
    pieces.push({
      text: plural(cards.overdue, 'card vencido', 'cards vencidos'),
      tone: cards.overdue ? 'warn' : 'good',
      title: `Quadro de Restrições: ${plural(cards.overdue, 'card vencido', 'cards vencidos')} de ${int(cards.open)} em aberto`,
    });
  const legalization = row.balance?.legalization;
  if (shown.has('balanco') && legalization?.forecast && legalization.lateDays > 0)
    pieces.push({
      text: `entrega +${plural(legalization.lateDays, 'd.u.', 'd.u.')}`,
      tone: 'warn',
      title: `Legalização: entrega prevista ${plural(legalization.lateDays, 'dia útil', 'dias úteis')} depois da contratual`,
    });
  return cellOf(pieces);
}

function prazoTotal(rows: readonly PortfolioRow[], totals: PortfolioTotals, shown: ReadonlySet<PortfolioModule>): PillarCell | undefined {
  const pieces: Piece[] = [];
  const ppc = totals.short.percent;
  if (shown.has('curto-prazo') && ppc !== undefined)
    pieces.push({ text: `PPC ${pct(ppc)}`, tone: ppcPillarTone(ppc), title: `PPC consolidado do período: ${pct(ppc)}` });
  const b = totals.balance;
  if (shown.has('balanco') && b.withIdp)
    pieces.push({
      text: `${int(b.behind)} de ${int(b.withIdp)} com IDP abaixo de 1,00`,
      tone: b.worst ? idpTone(b.worst.idp) : 'good',
      title: b.worst ? `Pior IDP: ${formatIdp(b.worst.idp)} em ${b.worst.work.name}` : 'IDP',
    });
  const r = totals.restrictions;
  if (shown.has('restricoes') && r.works)
    pieces.push({
      text: plural(r.overdue, 'card vencido', 'cards vencidos'),
      tone: r.overdue ? 'warn' : 'good',
      title: `Quadro de Restrições: ${plural(r.overdue, 'card vencido', 'cards vencidos')} em ${plural(r.overdueWorks, 'obra', 'obras')}`,
    });
  const late = rows.filter(row => row.balance?.legalization?.forecast && row.balance.legalization.lateDays > 0).map(row => row.work);
  if (shown.has('balanco') && late.length)
    pieces.push({
      text: `entrega atrasada em ${plural(late.length, 'obra', 'obras')}`,
      tone: 'warn',
      title: `Legalização com entrega prevista depois da contratual: ${[...late]
        .sort(byName)
        .map(work => work.name)
        .join(', ')}`,
    });
  return cellOf(pieces);
}

// ─── Custo ──────────────────────────────────────────────────────────────────────────────────────────────

const packagesPiece = (services: number, withCost: number): Piece => ({
  text: services ? `${pct((withCost / services) * 100)} dos pacotes com custo` : 'nenhum pacote',
  tone: 'neutral',
  title: `${int(withCost)} de ${plural(services, 'pacote', 'pacotes')} com custo apropriado`,
});
/** Com os reais: a parte apropriada aos pacotes e o orçamento carregado; sem os reais, os pacotes com custo. */
function budgetPieces(money: { budget: number; unassigned: number } | undefined, services: number, withCost: number): Piece[] {
  if (!money) return [packagesPiece(services, withCost)];
  const share = appropriatedShare(money);
  if (share === undefined) return [{ text: 'sem orçamento carregado', tone: 'neutral', title: 'Nenhum item de orçamento na visão Custos' }];
  const loaded = loadedBudget(money);
  return [
    {
      text: `${pct(share * 100)} apropriado aos pacotes`,
      tone: 'neutral',
      title: `${pct(share * 100)} do orçamento carregado está apropriado aos pacotes (${int(withCost)} de ${plural(
        services,
        'pacote',
        'pacotes',
      )} com custo); o valor agregado aparece com o orçamento apropriado na visão Custos`,
    },
    { text: `orçamento ${reaisShort(loaded)}`, tone: 'neutral', title: `Orçamento carregado: ${reaisShort(loaded)}` },
  ];
}

function custoOf(row: PortfolioRow): PillarCell | undefined {
  const c = row.cost;
  if (!c) return undefined;
  const points = c.real !== undefined && c.planned !== undefined ? c.real - c.planned : undefined;
  const tone: CellTone = points === undefined ? 'neutral' : costDeviationTone(points);
  const earned = c.money?.earned;
  const plannedValue = c.money?.plannedValue;
  const main: Piece =
    earned !== undefined && plannedValue !== undefined
      ? {
          text: `VA − VP ${signedReais(earned - plannedValue)}`,
          tone,
          title: `Valor agregado − valor planejado: ${signedReais(earned - plannedValue)}${
            points !== undefined ? ` (${signedPoints(points)} no físico)` : ''
          }`,
        }
      : points !== undefined
        ? { text: `${signedPoints(points)} no físico`, tone, title: `% físico real − planejado no peso vigente: ${signedPoints(points)}` }
        : c.status === 'no-baseline'
          ? { text: 'sem linha de base', tone: 'neutral', title: 'Sem linha de base manual: o planejado sai da linha de base' }
          : { text: 'sem medição', tone: 'neutral', title: 'Nenhuma medição fechada até o fim do período' };
  return cellOf([main, ...budgetPieces(c.money, c.services, c.servicesWithCost)]);
}

function custoTotal(rows: readonly PortfolioRow[], totals: PortfolioTotals): PillarCell | undefined {
  const t = totals.cost;
  if (!t.works) return undefined;
  let main: Piece;
  if (t.withEarned) {
    // A faixa da linha "Todas" pondera os pontos pelo orçamento das obras com valor agregado (VA − VP ÷ orçamento).
    const budget = rows.reduce(
      (total, row) =>
        total + (row.cost?.money?.earned !== undefined && row.cost.money.plannedValue !== undefined ? row.cost.money.budget : 0),
      0,
    );
    const deviation = t.earned - t.plannedValue;
    main = {
      text: `VA − VP ${signedReais(deviation)}`,
      tone: budget > 0 ? costDeviationTone((deviation / budget) * 100) : 'neutral',
      title: `Valor agregado − valor planejado somando ${plural(t.withEarned, 'obra', 'obras')}: ${signedReais(deviation)}`,
    };
  } else if (t.withMeasurement)
    main = {
      text: `${int(t.behind)} de ${int(t.withMeasurement)} atrás no físico`,
      tone: t.behind ? 'warn' : 'good',
      title: `Obras com o % físico real abaixo do planejado, entre as com medição fechada`,
    };
  else main = { text: 'sem medição', tone: 'neutral', title: 'Nenhuma obra com medição fechada até o fim do período' };
  const money = t.withMoney ? { budget: t.budget, unassigned: t.unassigned } : undefined;
  return cellOf([main, ...budgetPieces(money, t.services, t.servicesWithCost)]);
}

// ─── Qualidade ──────────────────────────────────────────────────────────────────────────────────────────

const qualidadeCell = (open: number, openAtStart: number, opened: number, resolved: number): PillarCell =>
  cellOf([
    {
      text: plural(open, 'pendência em aberto', 'pendências em aberto'),
      tone: open - openAtStart > 0 ? 'bad' : 'good',
      title: `Terminalidade: ${int(open)} em aberto no fim do período (${int(openAtStart)} no início)`,
    },
    {
      text: `${plural(opened, 'aberta', 'abertas')} e ${plural(resolved, 'resolvida', 'resolvidas')} no período`,
      tone: 'neutral',
      title: `${plural(opened, 'pendência aberta', 'pendências abertas')} e ${plural(resolved, 'resolvida', 'resolvidas')} no período`,
    },
  ])!;

// ─── SST ────────────────────────────────────────────────────────────────────────────────────────────────

interface SstInput {
  safety?: { open: number; openOver7: number; death: number };
  checklist?: { pending: number; due: number };
}
function sstCell({ safety, checklist }: SstInput): PillarCell | undefined {
  const pieces: Piece[] = [];
  if (safety) {
    pieces.push({
      text: plural(safety.open, 'apontamento em aberto', 'apontamentos em aberto'),
      tone: safety.openOver7 || safety.death ? 'bad' : 'good',
      title: `Segurança: ${int(safety.open)} em aberto, ${int(safety.openOver7)} há mais de 7 dias, ${int(safety.death)} com risco de morte`,
    });
    pieces.push({ text: `${int(safety.openOver7)} há mais de 7 dias`, tone: safety.openOver7 ? 'bad' : 'good', title: '' });
    if (safety.death) pieces.push({ text: plural(safety.death, 'risco de morte', 'riscos de morte'), tone: 'bad', title: '' });
  }
  if (checklist)
    pieces.push({
      text: plural(checklist.pending, 'checklist vencido hoje', 'checklists vencidos hoje'),
      tone: checklist.pending ? 'bad' : 'good',
      title: `Checklist de equipamentos: ${int(checklist.pending)} vencidos de ${int(checklist.due)} devidos hoje`,
    });
  const cell = cellOf(pieces);
  return cell && { ...cell, title: cell.title.replace(/\n+/g, '\n').trim() };
}

// ─── Tudo junto ─────────────────────────────────────────────────────────────────────────────────────────

export function pillarsOf(rows: readonly PortfolioRow[], totals: PortfolioTotals, shown: ReadonlySet<PortfolioModule>): PortfolioPillars {
  const visible = (key: PillarKey) => PILLAR_MODULES[key].some(module => shown.has(module));
  const cellsOf = (row: PortfolioRow): Partial<Record<PillarKey, PillarCell>> => {
    const t = row.terminality;
    const out: Partial<Record<PillarKey, PillarCell>> = {
      prazo: visible('prazo') ? prazoOf(row, shown) : undefined,
      custo: shown.has('custo') ? custoOf(row) : undefined,
      qualidade: shown.has('terminalidade') && t ? qualidadeCell(t.open, t.openAtStart, t.opened, t.resolved) : undefined,
      sst: sstCell({
        ...(shown.has('seguranca') && row.safety
          ? { safety: { open: row.safety.open, openOver7: row.safety.openOver7, death: row.safety.death.open } }
          : {}),
        ...(shown.has('checklist') && row.checklist ? { checklist: { pending: row.checklist.pending, due: row.checklist.due } } : {}),
      }),
    };
    return Object.fromEntries(Object.entries(out).filter(([, cell]) => cell)) as Partial<Record<PillarKey, PillarCell>>;
  };
  const list = rows.map(row => ({ work: row.work, cells: cellsOf(row) }));
  const s = totals.safety;
  const c = totals.checklist;
  const total: Partial<Record<PillarKey, PillarCell>> = {};
  const prazo = visible('prazo') ? prazoTotal(rows, totals, shown) : undefined;
  if (prazo) total.prazo = prazo;
  const custo = shown.has('custo') ? custoTotal(rows, totals) : undefined;
  if (custo) total.custo = custo;
  if (shown.has('terminalidade') && totals.terminality.works)
    total.qualidade = qualidadeCell(
      totals.terminality.open,
      totals.terminality.openAtStart,
      totals.terminality.opened,
      totals.terminality.resolved,
    );
  const sst = sstCell({
    ...(shown.has('seguranca') && s.works ? { safety: { open: s.open, openOver7: s.openOver7, death: s.death.open } } : {}),
    ...(shown.has('checklist') && c.works ? { checklist: { pending: c.pending, due: c.due } } : {}),
  });
  if (sst) total.sst = sst;
  // Pilar sem dado em nenhuma obra não ocupa coluna.
  const pillars = PILLAR_KEYS.filter(key => visible(key) && list.some(row => row.cells[key]));
  return { pillars, rows: list, total };
}

/** "Prazo: PPC 78%, IDP 0,93, 4 cards vencidos (atenção)": o pilar em uma linha de texto (Claudia e leitor de tela). */
export const pillarText = (key: PillarKey, cell: PillarCell | undefined) =>
  `${PILLAR_LABEL[key]}: ${cell ? `${[cell.main, ...cell.details].join(', ')} (${PILLAR_TONE_LABEL[cell.tone]})` : '—'}`;
