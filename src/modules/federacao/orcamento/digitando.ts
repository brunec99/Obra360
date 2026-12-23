/**
 * Arquivo próprio, sem `three` nem That Open, de propósito: a cena (scene.tsx) usa esta função nos atalhos de teclado
 * e, enquanto ela morava no visualizador.ts, o import de valor trazia as duas bibliotecas para o JavaScript de entrada
 * da página do modelo federado e anulava o `import()` sob demanda da cena. Não importe nada pesado aqui.
 */

/** Campo de texto com o foco: as teclas são de quem digita, não atalhos do 3D. */
const SEM_TEXTO = /^(checkbox|radio|range|color|button|submit|reset|file|image)$/i;

/** Foco num campo onde a tecla é texto (ou escolhe a opção da lista): aí os atalhos não valem. Caixa de seleção,
 * controle deslizante e cor não contam, senão os atalhos parariam depois de ligar uma disciplina no painel. */
export function digitando(alvo: EventTarget | null) {
  const el = alvo as HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  return el.tagName === 'INPUT' && !SEM_TEXTO.test((el as HTMLInputElement).type);
}
