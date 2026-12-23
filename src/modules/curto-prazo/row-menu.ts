import { ArrowRight, BetweenHorizontalStart, ChevronDown, ChevronUp, Eraser, SquareCheck, Trash2, TriangleAlert, X } from 'lucide-react';
import type { ContextMenuItem, ContextMenuSpec } from '@/modules/layout/context-menu';
import { carryDestination, carryLabel } from '@/modules/curto-prazo/bulk-bar';
import type { PrintKind } from '@/modules/curto-prazo/print-options';

/** Menu do botão direito da planilha do curto prazo (22/12/2026, modelo "Menu do botão direito", aprovado).
 *
 * A parte sem tela, que dá para testar sem navegador: quais itens a linha da semana mostra e com que condição.
 * Cada item só chama o que a planilha já faz pelo botão, pela lista ou pelo atalho, com a mesma condição e a mesma
 * resposta da tela (regra 5); o que a pessoa não pode fazer não aparece (regra 6: leitor, semana encerrada para quem
 * não é admin, semana anterior das vizinhas). Quem monta o estado e as ações é `commitments-overview.tsx`.
 *
 * Desde 23/12/2026 o "Limpar" não abre janela: limpa na hora e o aviso traz o Desfazer, pelo botão, pelo Delete e por
 * este menu. A janela só continua na linha com Não sem causa da lista (dado antigo), que o Desfazer não devolveria.
 * "Excluir" segue perguntando antes. */

/** O que a linha mostra e permite na hora do clique, nos mesmos valores que desenham os botões dela. */
export interface RowMenuState {
  name: string;
  /** A empresa da linha (o fornecedor escrito nela ou a da equipe); '' sem empresa. */
  company: string;
  /** '' | 'Sim' | 'Não', já contando o Não que aguarda a causa (o mesmo valor da lista Status). */
  status: string;
  /** Número da semana seguinte à da linha: é para lá que "Levar" cria a linha. */
  nextWeek: number;
  viewer: boolean;
  /** As células de linha travadas: semana encerrada para quem não é admin ou semana anterior das vizinhas. */
  readOnly: boolean;
  /** Inserir acima e mover: só na semana analisada, para quem a edita. */
  arrange: boolean;
  /** Há linha visível acima / abaixo para onde mover (as setas do cartão param na primeira e na última). */
  canMoveUp: boolean;
  canMoveDown: boolean;
  /** A caixa de marcar da linha está marcada. */
  selected: boolean;
  /** Os botões da coluna Apontamento que a linha mostra (`followUpOf`). */
  followUp: { carry: boolean; restriction: boolean; clear: boolean };
  /** Já existe a mesma linha na semana seguinte: o botão diz "Levar de novo". */
  carried: boolean;
}

export interface RowMenuActions {
  markYes: () => void;
  markNo: () => void;
  clear: () => void;
  carry: () => void;
  restriction: () => void;
  insertAbove: () => void;
  moveUp: () => void;
  moveDown: () => void;
  toggleSelect: () => void;
  remove: () => void;
}

/** "Alvenaria 9º pav. · Construtora X": o que foi clicado, na linha de cima do menu. */
export const rowMenuTitle = (name: string, company: string) => (company.trim() ? `${name} · ${company.trim()}` : name);

/** A pergunta pronta do "Perguntar à Claudia sobre esta atividade" (regra 12). */
export const rowClaudiaQuestion = (name: string, company: string, week: number) =>
  `Sobre a atividade ${name}${company.trim() ? ` (${company.trim()})` : ''} na semana ${week} do curto prazo: como ela está e o que fazer?`;

/** Regra 7: botão direito numa linha marcada, com outras marcadas, vale para as marcadas; numa linha não marcada
 * (ou quando ela é a única marcada) vale só para ela. `selectedIds` são as marcadas à vista, como a barra conta. */
export function rowMenuScope(rowId: string, selectedIds: readonly string[]): 'row' | 'selection' {
  return selectedIds.length > 1 && selectedIds.includes(rowId) ? 'selection' : 'row';
}

/** O menu de uma linha da semana. `claudia` vem pronto (`claudiaMenuItem`), ou null quando a tela não tem Claudia. */
export function rowMenu(state: RowMenuState, actions: RowMenuActions, claudia: ContextMenuItem | null): ContextMenuSpec {
  const { status, followUp } = state;
  const rowEditable = !state.readOnly;
  return {
    title: rowMenuTitle(state.name, state.company),
    items: [
      // Apontamento: aberto mesmo na semana encerrada; só o leitor não aponta (a lista Status fica travada para ele).
      !state.viewer && { label: 'Apontar Sim', checked: status === 'Sim', onSelect: actions.markYes },
      !state.viewer && { label: 'Apontar Não e escolher a causa', checked: status === 'Não', onSelect: actions.markNo },
      // Delete (ou Backspace) na célula Status faz o mesmo "Limpar": sem janela, com o Desfazer no aviso.
      followUp.clear && { label: 'Limpar o apontamento', icon: Eraser, shortcut: 'Delete', onSelect: actions.clear },
      { type: 'separator' },
      followUp.carry && {
        label: state.carried ? `Levar de novo para a semana ${state.nextWeek}` : `Levar para a semana ${state.nextWeek}`,
        icon: ArrowRight,
        onSelect: actions.carry,
      },
      followUp.restriction && { label: 'Gerar restrição', icon: TriangleAlert, onSelect: actions.restriction },
      { type: 'separator' },
      state.arrange && { label: 'Inserir linha acima', icon: BetweenHorizontalStart, onSelect: actions.insertAbove },
      state.arrange && state.canMoveUp && { label: 'Subir uma posição', icon: ChevronUp, onSelect: actions.moveUp },
      state.arrange && state.canMoveDown && { label: 'Descer uma posição', icon: ChevronDown, onSelect: actions.moveDown },
      !state.viewer && {
        label: state.selected ? 'Desmarcar a linha' : 'Marcar a linha',
        icon: state.selected ? X : SquareCheck,
        onSelect: actions.toggleSelect,
      },
      { type: 'separator' },
      claudia,
      { type: 'separator' },
      rowEditable && { label: 'Excluir linha', icon: Trash2, danger: true, onSelect: actions.remove },
    ],
  };
}

/** O que as linhas marcadas mostram na hora do clique, nos valores da barra de linhas marcadas. */
export interface SelectionMenuState {
  count: number;
  /** Quantas das marcadas se podem excluir (o "Excluir N" da barra); 0 tira o item. */
  deletable: number;
  /** Quantas das marcadas o "Levar N" da barra leva para a semana seguinte (`carryPlan`); 0 tira o item. */
  carriable: number;
  /** Número da semana para onde vão, quando é a mesma para todas; com as Semanas vizinhas pode não ser. */
  carryWeek?: number;
  /** A barra está gravando (apontamento em lote ou exclusão): os botões dela ficam travados. */
  busy: boolean;
  /** Todas já estão com Sim / com Não (o ✓ do item). */
  allYes: boolean;
  allNo: boolean;
  /** "Sim" com a justificativa mantida grava alguma coisa; sem nada a gravar, o "Aplicar" da barra fica travado. */
  yesWrites: boolean;
}

export interface SelectionMenuActions {
  markYes: () => void;
  markNo: () => void;
  /** O "Levar N" da barra: o mesmo lote, com as mesmas linhas de fora e um Desfazer só. */
  carry: () => void;
  clearSelection: () => void;
  remove: () => void;
}

/** O menu das linhas marcadas: o caminho da barra (Status, "Aplicar a N", "Levar N", "Desmarcar", "Excluir N"). A
 * barra não limpa apontamento em lote, então o menu também não. O "Levar" usa o texto do botão da barra ("Levar 3" ou
 * "Levar 3 de 5", quando alguma marcada fica de fora) e diz o destino, que na barra está na dica do botão. */
export function selectionMenu(state: SelectionMenuState, actions: SelectionMenuActions): ContextMenuSpec {
  const { count, deletable, carriable, busy } = state;
  return {
    title: `${count} linhas marcadas`,
    items: [
      { label: `Apontar Sim nas ${count}`, checked: state.allYes, disabled: busy || !state.yesWrites, onSelect: actions.markYes },
      { label: `Apontar Não nas ${count} e escolher a causa`, checked: state.allNo, disabled: busy, onSelect: actions.markNo },
      { type: 'separator' },
      carriable > 0 && {
        label: `${carryLabel(count, carriable)} para ${carryDestination(state.carryWeek)}`,
        icon: ArrowRight,
        disabled: busy,
        onSelect: actions.carry,
      },
      { type: 'separator' },
      { label: 'Desmarcar', icon: X, disabled: busy, onSelect: actions.clearSelection },
      { type: 'separator' },
      deletable > 0 && {
        label: `Excluir ${deletable} ${deletable === 1 ? 'linha' : 'linhas'}`,
        icon: Trash2,
        danger: true,
        disabled: busy,
        onSelect: actions.remove,
      },
    ],
  };
}

/** Qual dos dois PDFs o "Gerar PDF desta aba" do menu geral abre: o do fechamento quando a semana analisada já tem
 * apontamento (algum Sim ou Não gravado), o do planejamento antes disso. Os dois botões continuam na tela. */
export function printKindOf(rows: readonly { fulfilled?: boolean }[]): PrintKind {
  return rows.some(row => row.fulfilled !== undefined) ? 'fechamento' : 'planejamento';
}

export const PRINT_LABELS: Record<PrintKind, string> = { planejamento: 'PDF do planejamento', fechamento: 'PDF do fechamento' };
