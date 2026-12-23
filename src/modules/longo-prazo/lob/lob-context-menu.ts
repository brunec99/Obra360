import {
  ClipboardList,
  Info,
  Layers,
  Link2,
  LocateFixed,
  LockOpen,
  Minus,
  Plus,
  Ruler,
  SquareDashed,
  SquarePlus,
  Trash2,
  X,
} from 'lucide-react';
import type { LocalDate } from '@/domain/lob';
import type { ContextMenuItem, ContextMenuLine, ContextMenuSpec } from '@/modules/layout/context-menu';
import type { LobTaskTab } from './lob-task-dialog';

/* Menu do botão direito da Linha de Balanço (22/12/2026, modelo "Menu do botão direito", regras 5 a 10): a lista de
 * cada menu, sem tela, para dar para testar. A tela (`lob-view.tsx`) junta o estado da hora e as ações que já tem.
 * - Bloco (barra, marco ou o tracejado dele no gráfico, e a linha da Tabela): Informações, Predecessoras, Lançar
 *   medição, Editar o pacote, Marcar, Criar pendência, Claudia e Excluir. Com as datas travadas some o que mexe no
 *   cronograma (Editar o pacote e Excluir) e entra "Liberar datas" no fim (regra 6).
 * - Bloco marcado, com 2 ou mais marcados: o menu vale para os marcados (regra 7).
 * - Ponto vazio de uma linha: Nova tarefa aqui, Lançar fluxo, Ir para hoje e o zoom, com o menu geral embaixo.
 * Cada item só chama o que o botão, o clique ou o atalho de hoje já fazem (regra 5) e mostra o atalho que já
 * existe (regra 8). */

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** "11/11". */
const dayMonth = (date: LocalDate) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;
/** "11/11/26". */
const dayMonthYear = (date: LocalDate) => `${dayMonth(date)}/${date.slice(2, 4)}`;

/** Linha de cima do menu do bloco: "Alvenaria · 9º pav. · 03/02 a 14/02"; no marco, só o dia dele. */
export function lobBlockMenuTitle(serviceName: string, localName: string, start: LocalDate, finish: LocalDate, milestone: boolean) {
  return `${serviceName} · ${localName} · ${milestone ? dayMonth(start) : `${dayMonth(start)} a ${dayMonth(finish)}`}`;
}

/** Linha de cima do menu do ponto vazio: "9º pav. · 03/02/27". */
export const lobAreaMenuTitle = (localName: string, date: LocalDate) => `${localName} · ${dayMonthYear(date)}`;

/** A pergunta pronta do "Perguntar à Claudia sobre este bloco" (modelo aprovado). */
export const lobBlockQuestion = (serviceName: string, localName: string) =>
  `Sobre o bloco ${serviceName} · ${localName} na Linha de Balanço: como está o avanço, as predecessoras e o que pode atrasar?`;

/** Regra 7: o botão direito num bloco marcado, com 2 ou mais marcados, abre o menu dos marcados. Fora da marcação
 * (ou com um só marcado) vale o menu do bloco, que antes o seleciona. Sem edição não há marcação a usar. */
export const usesMarkedMenu = (id: string, marked: ReadonlySet<string>, markedCount: number, readOnly: boolean) =>
  !readOnly && markedCount >= 2 && marked.has(id);

export interface LobBlockMenuInput {
  serviceName: string;
  localName: string;
  start: LocalDate;
  /** Término (o último dia útil), como no painel do bloco. */
  finish: LocalDate;
  milestone: boolean;
  /** Quantas predecessoras o bloco tem. */
  predecessors: number;
  /** Quantos blocos o serviço tem na obra (o pacote). */
  packageBlocks: number;
  /** O bloco está marcado para excluir em lote. */
  marked: boolean;
  /** Consulta ou cenário adotado: nada se altera (regra 6). */
  readOnly: boolean;
  /** "Datas travadas" no cadeado do gráfico. */
  locked: boolean;
  /** Quem abre o Quadro de Restrições (o mesmo `canPend` da janela). */
  canPend: boolean;
  /** Atalho do marcar: no gráfico, Ctrl/⌘/Shift + clique; a Tabela marca pela caixa e não tem atalho. */
  markShortcut?: string;
  /** O item da Claudia, já montado na hora de abrir (`claudiaMenuItem`); null sem Claudia na tela. */
  claudia: ContextMenuItem | null;
  openTask: (tab?: LobTaskTab) => void;
  editPackage: () => void;
  toggleMark: () => void;
  createPending: () => void;
  deleteBlock: () => void;
  unlock: () => void;
}

/** Menu do bloco (barra, marco, tracejado da linha de base e linha da Tabela abrem o mesmo). */
export function lobBlockMenu(input: LobBlockMenuInput): ContextMenuSpec {
  const { readOnly, locked } = input;
  const items: ContextMenuLine[] = [
    { label: 'Informações da tarefa', icon: Info, shortcut: 'Enter', onSelect: () => input.openTask() },
    { label: `Predecessoras (${input.predecessors})`, icon: Link2, onSelect: () => input.openTask('predecessoras') },
    // A aba Medição existe sempre na janela; em consulta ela só mostra, então o item sai (regra 6).
    !readOnly && { label: 'Lançar medição do bloco', icon: Ruler, onSelect: () => input.openTask('medicao') },
    { type: 'separator' },
    !readOnly &&
      !locked && {
        label: `Editar o pacote (${plural(input.packageBlocks, 'bloco', 'blocos')})`,
        icon: Layers,
        onSelect: input.editPackage,
      },
    !readOnly && {
      label: input.marked ? 'Desmarcar o bloco' : 'Marcar o bloco',
      icon: SquareDashed,
      shortcut: input.markShortcut,
      onSelect: input.toggleMark,
    },
    { type: 'separator' },
    input.canPend && { label: 'Criar pendência', icon: ClipboardList, onSelect: input.createPending },
    input.claudia,
    { type: 'separator' },
    !readOnly &&
      !locked && { label: input.milestone ? 'Excluir marco' : 'Excluir bloco', icon: Trash2, danger: true, onSelect: input.deleteBlock },
    // Datas travadas: o que mexe no cronograma some e o cadeado abre daqui (só para quem poderia abri-lo).
    !readOnly && locked && { label: 'Liberar datas', icon: LockOpen, onSelect: input.unlock },
  ];
  return {
    title: lobBlockMenuTitle(input.serviceName, input.localName, input.start, input.finish, input.milestone),
    items,
  };
}

export interface LobMarkedMenuInput {
  /** Blocos marcados (os que existem na obra). */
  marked: number;
  /** Os que podem sair: bloco já medido fica de fora, como na barra dos marcados. */
  deletable: number;
  busy: boolean;
  deleteMarked: () => void;
  unmark: () => void;
}

/** Menu dos blocos marcados (regra 7): os mesmos dois botões da barra "N blocos marcados". */
export function lobMarkedMenu(input: LobMarkedMenuInput): ContextMenuSpec {
  return {
    title: plural(input.marked, 'bloco marcado', 'blocos marcados'),
    items: [
      {
        label: `Excluir ${plural(input.deletable, 'bloco', 'blocos')}`,
        icon: Trash2,
        // A tecla Delete da tela exclui os marcados, com a mesma pergunta.
        shortcut: 'Delete',
        danger: true,
        disabled: input.busy || !input.deletable,
        onSelect: input.deleteMarked,
      },
      { label: 'Desmarcar', icon: X, onSelect: input.unmark },
    ],
  };
}

export interface LobAreaMenuInput {
  localName: string;
  /** O dia útil sob o ponteiro (o mesmo do duplo clique). */
  date: LocalDate;
  readOnly: boolean;
  busy: boolean;
  /** O zoom ainda pode aproximar ou afastar (os botões + e − da barra). */
  canZoomIn: boolean;
  canZoomOut: boolean;
  newTask: () => void;
  launchFlow: () => void;
  goToday: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

/** Menu do ponto vazio de uma linha do gráfico (um local, numa data), com o menu geral embaixo. */
export function lobAreaMenu(input: LobAreaMenuInput): ContextMenuSpec {
  const { readOnly, busy } = input;
  return {
    title: lobAreaMenuTitle(input.localName, input.date),
    items: [
      !readOnly && { label: 'Nova tarefa aqui', icon: SquarePlus, shortcut: 'Duplo clique', disabled: busy, onSelect: input.newTask },
      !readOnly && { label: 'Lançar fluxo', icon: Plus, disabled: busy, onSelect: input.launchFlow },
      { type: 'separator' },
      { label: 'Ir para hoje', icon: LocateFixed, shortcut: 'H', onSelect: input.goToday },
      { label: 'Aproximar', icon: Plus, shortcut: '+', disabled: !input.canZoomIn, onSelect: input.zoomIn },
      { label: 'Afastar', icon: Minus, shortcut: '−', disabled: !input.canZoomOut, onSelect: input.zoomOut },
    ],
    withGeneral: true,
  };
}
