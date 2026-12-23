import { ArrowRight, ExternalLink, Link2, Plus, Tag, Trash2, UserRound, X } from 'lucide-react';
import {
  PENDING_STATUSES,
  PENDING_STATUS_LABELS,
  PENDING_TAGS,
  PENDING_TAG_LABELS,
  statusNeedsReason,
  type PendingCard,
  type PendingStatus,
  type PendingTag,
} from '@/domain/pending-board';
import type { ContextMenuItem, ContextMenuSpec } from '@/modules/layout/context-menu';

/** Menu do botão direito no Quadro de Restrições (22/12/2026, modelo "Menu do botão direito", aprovado): o
 * menu do card e o da coluna, montados aqui sem tela para dar para testar sem navegador. Cada item só chama o
 * que o quadro já faz (regra 5): "Mover para" é o mesmo caminho do "⋮" do card (motivo ao pausar e cancelar,
 * "Concluir assim mesmo" com item de checklist aberto); "Trocar o responsável" abre o card com o foco no
 * campo, onde a troca pede a confirmação de sempre; a etiqueta grava pelo mesmo comando do seletor do card
 * aberto. O que a pessoa não pode fazer não aparece (regra 6): "Excluir card" só para quem criou ou o admin.
 * A novidade aprovada é "Copiar o link do card", o mesmo `?card=` dos e-mails de menção. O "⋮" e o arrasto
 * continuam (regra 10). */

export interface CardMenuActions {
  open: () => void;
  move: (status: PendingStatus) => void;
  reassign: () => void;
  setTag: (tag: PendingTag) => void;
  copyLink: () => void;
  /** Ausente para quem não pode excluir (`canDeleteCard`): o item some. */
  remove?: () => void;
  /** "Perguntar à Claudia…" já montado (`claudiaMenuItem`); null sem Claudia na tela. */
  claudia: ContextMenuItem | null;
}

/** "Pausado…" e "Cancelado…": as reticências avisam que a coluna pede motivo antes de mover. */
export const moveLabel = (status: PendingStatus) => `${PENDING_STATUS_LABELS[status]}${statusNeedsReason(status) ? '…' : ''}`;

/** A pergunta pronta do "Perguntar à Claudia sobre esta pendência". */
export const cardClaudiaQuestion = (title: string) =>
  `Sobre a pendência "${title}" no Quadro de Restrições: o que falta para resolver e o que ela está travando?`;

/** A pergunta antes de excluir, a mesma no card aberto e no menu do botão direito. */
export const deleteCardConfirmation = (title: string) => ({
  title: 'Excluir este card?',
  description: `“${title}” sai do quadro com a conversa e as checklists. Não dá para desfazer.`,
  confirmLabel: 'Excluir card',
  tone: 'danger' as const,
});

/** Menu do card: título do card em cima; a coluna e a etiqueta atuais com ✓ e sem ação, como no "⋮" e no
 * seletor do card aberto. O Enter no título do card já abre o card. */
export function cardMenu(card: Pick<PendingCard, 'title' | 'status' | 'tag'>, actions: CardMenuActions): ContextMenuSpec {
  return {
    title: card.title,
    items: [
      { label: 'Abrir o card', icon: ExternalLink, shortcut: 'Enter', onSelect: actions.open },
      { type: 'separator' },
      {
        label: 'Mover para',
        icon: ArrowRight,
        submenu: PENDING_STATUSES.map(status => ({
          label: moveLabel(status),
          checked: status === card.status,
          onSelect: status === card.status ? undefined : () => actions.move(status),
        })),
      },
      { label: 'Trocar o responsável', icon: UserRound, onSelect: actions.reassign },
      {
        label: 'Etiqueta',
        icon: Tag,
        submenu: PENDING_TAGS.map(tag => ({
          label: PENDING_TAG_LABELS[tag],
          checked: tag === card.tag,
          onSelect: tag === card.tag ? undefined : () => actions.setTag(tag),
        })),
      },
      { type: 'separator' },
      { label: 'Copiar o link do card', icon: Link2, onSelect: actions.copyLink },
      actions.claudia,
      { type: 'separator' },
      actions.remove && { label: 'Excluir card', icon: Trash2, danger: true, onSelect: actions.remove },
    ],
  };
}

export interface ColumnMenuActions {
  /** O mesmo "+ Nova pendência" do pé da coluna A fazer (só ela tem). */
  create: () => void;
  /** O mesmo "Limpar filtros" da barra; ausente sem filtro ligado. */
  clearFilters?: () => void;
}

/** Menu do espaço vazio de uma coluna e do cabeçalho dela (nome e contador), com o menu geral embaixo. */
export function columnMenu(status: PendingStatus, actions: ColumnMenuActions): ContextMenuSpec {
  return {
    title: `Coluna ${PENDING_STATUS_LABELS[status]}`,
    items: [
      status === 'todo' && { label: 'Nova pendência', icon: Plus, onSelect: actions.create },
      actions.clearFilters && { label: 'Limpar filtros', icon: X, onSelect: actions.clearFilters },
    ],
    withGeneral: true,
  };
}
