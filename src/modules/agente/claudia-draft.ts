/** Pergunta pronta para a Claudia (22/12/2026, regra 12 do modelo "Menu do botão direito"): o menu do botão
 * direito abre a Claudia com a pergunta já escrita, e a pessoa revisa e envia. Nada é enviado daqui.
 *
 * Quem recebe é a Claudia que está na tela: a janela do admin (`ClaudiaProvider`) ou a gaveta da obra
 * (`AgentButton`). Cada uma se registra enquanto está disponível; sem nenhuma, o menu não mostra o item. */

export interface ClaudiaDraftTarget {
  /** Abre a Claudia com o texto no campo de pergunta e o foco nele. */
  open: (text: string) => void;
  /** Atalho que abre essa Claudia ("Mod+J"), quando existe. */
  shortcut?: string;
}

const targets: ClaudiaDraftTarget[] = [];
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());

/** Registra uma Claudia que pode receber a pergunta; devolve a função que tira o registro. */
export function registerClaudiaDraftTarget(target: ClaudiaDraftTarget): () => void {
  targets.push(target);
  notify();
  return () => {
    const index = targets.indexOf(target);
    if (index >= 0) targets.splice(index, 1);
    notify();
  };
}

/** A Claudia que recebe agora: a última registrada. */
export const claudiaDraftTarget = (): ClaudiaDraftTarget | undefined => targets[targets.length - 1];

/** Para `useSyncExternalStore`: avisa quando uma Claudia entra ou sai. */
export function subscribeClaudiaDraft(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Abre a Claudia com a pergunta. Devolve false quando não há Claudia na tela. */
export function sendDraftToClaudia(text: string): boolean {
  const target = claudiaDraftTarget();
  if (!target) return false;
  target.open(text);
  return true;
}
