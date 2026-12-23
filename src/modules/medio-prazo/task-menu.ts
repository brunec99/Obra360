import type { MenuLine } from '@/domain/context-menu';

/* Menu do botão direito da tarefa no cronograma do médio prazo (22/12/2026, modelo "Menu do botão direito"):
 * quais itens aparecem, em que ordem, com que rótulo e com que atalho. A linha da grade, a barra do Gantt e o
 * marco abrem o mesmo menu; o Gantt de legalização da aba 1.1 também, porque usa o mesmo cronograma. A tela
 * (`schedule-sheet.tsx`) põe o ícone e a ação de cada item, sempre a mesma função do botão da barra ou do
 * atalho de hoje (regra 5). Aqui fica a parte que dá para testar sem navegador
 * (tests/medio-prazo-context-menu.test.ts). */

export type TaskMenuAction =
  | 'info'
  | 'copy'
  | 'paste'
  | 'insert'
  | 'indent'
  | 'outdent'
  | 'up'
  | 'down'
  | 'link'
  | 'unlink'
  | 'pend'
  | 'carry'
  | 'timeline'
  | 'scroll'
  | 'claudia'
  | 'remove'
  | 'unlock';

export interface TaskMenuEntry {
  action: TaskMenuAction;
  label: string;
  /** O atalho que já existe na grade, escrito como o menu comum espera ("Mod" é Ctrl ou ⌘). */
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
}
export type TaskMenuLine = MenuLine<TaskMenuEntry>;

/** O que a tela sabe na hora do clique. As condições são as mesmas dos botões da barra. */
export interface TaskMenuState {
  /** Linhas que o menu vale: 1 (a clicada) ou as da seleção de várias, quando o clique cai dentro dela (regra 7). */
  count: number;
  /** Grade liberada: não é papel Consulta, o cadeado está aberto e o plano não é linha de base (`canEdit`). */
  canEdit: boolean;
  /** Filtro, busca ou período valendo: inserir, recuar, mover, vincular e excluir ficam de fora, como na barra. */
  filtering: boolean;
  /** Subir e descer têm para onde ir (`stepTarget`). */
  canMoveUp: boolean;
  canMoveDown: boolean;
  /** "Criar pendência" como o botão: quem abre o Quadro de Restrições, com a tarefa que pode virar card agora. */
  canPend: boolean;
  /** "Levar para o curto prazo" como o botão (só no cronograma do mês, com o curto prazo liberado). */
  canCarry: boolean;
  /** A tarefa (com várias, a ativa, como o botão da barra) já está na Linha do Tempo: o item vira "Remover". */
  onTimeline: boolean;
  /** O Gantt está à vista: "Rolar até a tarefa" leva a escala até a barra. */
  ganttShown: boolean;
  /** Cadeado fechado que a pessoa pode abrir: "Liberar edição" no fim (regra 6). */
  canUnlock: boolean;
}

/** Linha de cima do menu: "7 · Alvenaria 9º pav." ou "3 tarefas marcadas". */
export function taskMenuTitle(count: number, id: number, name: string): string {
  return count > 1 ? `${count} tarefas marcadas` : `${id} · ${name.trim() || 'Sem nome'}`;
}

const separator = { type: 'separator' } as const;

/** Os itens na ordem do modelo. Com uma tarefa só, "Vincular" aparece apagado, com "(marque 2 ou mais)"; com
 * várias, saem os itens que só valem para uma (Informações, Inserir, Criar pendência, Levar, Rolar, Claudia).
 * Com o cadeado fechado, papel Consulta ou linha de base, ficam só os que não editam e o "Liberar edição". */
export function taskMenuLines(state: TaskMenuState): TaskMenuLine[] {
  const many = state.count > 1;
  const info: TaskMenuEntry = { action: 'info', label: 'Informações da tarefa', shortcut: 'Shift+F2' };
  const copy: TaskMenuEntry = { action: 'copy', label: 'Copiar', shortcut: 'Mod+C' };
  const scroll: TaskMenuEntry = { action: 'scroll', label: 'Rolar até a tarefa', shortcut: 'Mod+Shift+F5' };
  const claudia: TaskMenuEntry = { action: 'claudia', label: 'Perguntar à Claudia sobre esta tarefa' };
  if (!state.canEdit)
    return [
      !many && info,
      separator,
      copy,
      separator,
      !many && state.ganttShown && scroll,
      !many && claudia,
      separator,
      state.canUnlock && { action: 'unlock', label: 'Liberar edição' },
    ];
  // Inserir, recuar, mover, vincular e excluir pedem a grade inteira, sem filtro, como os botões da barra.
  const structural = !state.filtering;
  return [
    !many && info,
    separator,
    copy,
    { action: 'paste', label: 'Colar', shortcut: 'Mod+V' },
    separator,
    // O Insert da grade põe a linha nova logo abaixo da selecionada (`insertBelow`): o rótulo diz o mesmo.
    !many && structural && { action: 'insert', label: 'Inserir tarefa abaixo', shortcut: 'Insert' },
    structural && { action: 'indent', label: many ? 'Recuar tarefas' : 'Recuar tarefa', shortcut: 'Alt+Shift+→' },
    structural && { action: 'outdent', label: 'Diminuir recuo', shortcut: 'Alt+Shift+←' },
    structural && state.canMoveUp && { action: 'up', label: many ? 'Subir linhas' : 'Subir linha', shortcut: 'Alt+Shift+↑' },
    structural && state.canMoveDown && { action: 'down', label: many ? 'Descer linhas' : 'Descer linha', shortcut: 'Alt+Shift+↓' },
    structural &&
      (many
        ? { action: 'link', label: 'Vincular em sequência', shortcut: 'Mod+F2' }
        : { action: 'link', label: 'Vincular (marque 2 ou mais)', shortcut: 'Mod+F2', disabled: true }),
    structural && { action: 'unlink', label: 'Desvincular', shortcut: 'Mod+Shift+F2' },
    separator,
    !many && state.canPend && { action: 'pend', label: 'Criar pendência' },
    !many && state.canCarry && { action: 'carry', label: 'Levar para o curto prazo' },
    { action: 'timeline', label: state.onTimeline ? 'Remover da Linha do Tempo' : 'Adicionar à Linha do Tempo' },
    !many && state.ganttShown && scroll,
    !many && claudia,
    separator,
    structural && {
      action: 'remove',
      label: many ? `Excluir ${state.count} tarefas` : 'Excluir tarefa',
      shortcut: 'Delete',
      danger: true,
    },
  ];
}
