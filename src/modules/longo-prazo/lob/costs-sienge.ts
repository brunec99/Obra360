/** Funções puras do "Buscar do Sienge" da tela Custos (23/11/2026): juntam as linhas vindas do
 * orçamento do Sienge ao rascunho dos itens de custo. O item é reconhecido pelo código ("UC7
 * 03.001.004"): quem já está na tela tem descrição e valor atualizados e mantém o pacote; quem é novo
 * entra como não apropriado. Nada é gravado aqui: só o "Salvar" da tela grava.
 *
 * Item repartido (02/12/2026): um item do Sienge pode estar em várias linhas de mesmo código, uma por
 * pacote, como na carga dos pesos do Prevision (`src/domain/lob-prevision-costs.ts`), em que o
 * canteiro, por exemplo, é rateado por todos os pacotes. A busca trata essas linhas como um item só:
 * valor novo é repartido entre elas na mesma proporção de antes, e a repartição continua. */
import type { LobId } from '@/domain/lob';
import { splitCents } from '@/domain/lob-prevision-costs';
import { siengeSheetOfCode, type SiengeCostLine } from '@/domain/sienge-budget';
import { addItems, removeItems, updateItem, type DraftContext, type DraftCost } from './costs-model';

export interface SiengeMergeSummary {
  /** Linhas novas, que entram como não apropriadas. */
  added: number;
  /** Linhas novas que herdaram o pacote de itens do mesmo ramo já apropriados noutro nível de detalhe. */
  inherited: number;
  /** Itens que já estavam na tela e mudaram de valor ou descrição. */
  updated: number;
  /** Itens que já estavam na tela e continuam iguais. */
  unchanged: number;
  /** Itens do Sienge que saem da tela: não estão mais no orçamento ou estavam noutro nível de detalhe. */
  removed: number;
  /** Soma das linhas trazidas. */
  total: number;
}

const cents = (value: number) => Math.round(value * 100) / 100;

/** Como uma linha nova se reparte pelos pacotes quando o nível de detalhe mudou: na proporção do item
 * do mesmo ramo acima dela (o grupo, com todas as linhas dele) ou dos itens abaixo dela, somados por
 * pacote. Só herda quando todo o ramo está apropriado; com alguma parte não apropriada, a linha entra
 * inteira como não apropriada. Sem isso, trocar o nível jogaria fora a apropriação feita. */
function inheritedShares(code: string, sienge: readonly DraftCost[]): [LobId, number][] {
  let nearest: string | undefined;
  for (const item of sienge) if (code.startsWith(`${item.code}.`) && (!nearest || item.code!.length > nearest.length)) nearest = item.code;
  const branch = nearest ? sienge.filter(item => item.code === nearest) : sienge.filter(item => item.code!.startsWith(`${code}.`));
  if (!branch.length || branch.some(item => !item.serviceId)) return [];
  const shares = new Map<LobId, number>();
  for (const item of branch) shares.set(item.serviceId!, (shares.get(item.serviceId!) ?? 0) + item.amount);
  return [...shares];
}

/** Junta as linhas do Sienge ao rascunho. `sheetIds` são as unidades construtivas trazidas: os itens
 * do Sienge dessas unidades que não vieram agora saem do rascunho (ficar com eles contaria o mesmo
 * custo duas vezes); os das outras unidades e os itens digitados ou colados não mudam. */
export function mergeSiengeBudget(
  draft: readonly DraftCost[],
  lines: readonly SiengeCostLine[],
  sheetIds: Iterable<number>,
  context: DraftContext,
): { draft: DraftCost[]; summary: SiengeMergeSummary } {
  const sheets = new Set(sheetIds);
  const sienge = draft.filter(item => {
    const sheet = siengeSheetOfCode(item.code);
    return sheet !== null && sheets.has(sheet);
  });
  // Todas as linhas de cada código, na ordem da tela: mais de uma = item repartido entre pacotes.
  const byCode = new Map<string, DraftCost[]>();
  for (const item of sienge) byCode.set(item.code!, [...(byCode.get(item.code!) ?? []), item]);

  const summary: SiengeMergeSummary = { added: 0, inherited: 0, updated: 0, unchanged: 0, removed: 0, total: 0 };
  const kept = new Set<LobId>();
  const fresh: { serviceId?: LobId; code: string; description: string; amount: number }[] = [];
  let next = [...draft];
  for (const line of lines) {
    if (!sheets.has(line.sheetId)) continue;
    summary.total = cents(summary.total + line.amount);
    const current = byCode.get(line.code);
    if (!current) {
      const shares = inheritedShares(line.code, sienge);
      summary.added++;
      if (!shares.length) {
        fresh.push({ code: line.code, description: line.description, amount: line.amount });
        continue;
      }
      summary.inherited++;
      const amounts = splitCents(
        line.amount,
        shares.map(([, amount]) => amount),
      );
      shares.forEach(([serviceId], index) => {
        // Parte zerada só entra se for a única: linha de R$ 0 em cada pacote não ajuda ninguém.
        if (amounts[index] > 0 || shares.length === 1)
          fresh.push({ serviceId, code: line.code, description: line.description, amount: amounts[index] });
      });
      continue;
    }
    for (const piece of current) kept.add(piece.id);
    const amount = cents(line.amount);
    const was = cents(current.reduce((s, piece) => s + piece.amount, 0));
    if (was === amount && current.every(piece => piece.description === line.description)) {
      summary.unchanged++;
      continue;
    }
    summary.updated++;
    const amounts =
      current.length === 1
        ? [amount]
        : splitCents(
            amount,
            current.map(piece => piece.amount),
          );
    current.forEach((piece, index) => {
      if (piece.description !== line.description || piece.amount !== amounts[index])
        next = updateItem(next, piece.id, { description: line.description, amount: amounts[index] });
    });
  }
  const stale = sienge.filter(item => !kept.has(item.id)).map(item => item.id);
  summary.removed = stale.length;
  next = addItems(removeItems(next, stale), fresh, context);
  return { draft: next, summary };
}
