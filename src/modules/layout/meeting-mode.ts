/** Modo reunião: o sistema inteiro cresce um degrau, para ler no projetor da sala. É só o tamanho da fonte raiz
 * (`html[data-zoom="reuniao"]`); todo espaçamento em `rem` acompanha. A escolha fica no navegador da pessoa.
 *
 * Desde 22/12/2026 o estado mora aqui, fora do botão, porque o menu do botão direito também liga e desliga o modo
 * (regra 11 do modelo "Menu do botão direito") e o botão do cabeçalho precisa acompanhar. */

const KEY = 'obra360-zoom';
const listeners = new Set<() => void>();
let current: boolean | null = null;

function read(): boolean {
  if (current !== null) return current;
  try {
    current = localStorage.getItem(KEY) === 'reuniao';
  } catch {
    current = false;
  }
  apply(current);
  return current;
}

function apply(on: boolean) {
  if (on) document.documentElement.dataset.zoom = 'reuniao';
  else delete document.documentElement.dataset.zoom;
}

export const meetingModeOn = (): boolean => (typeof window === 'undefined' ? false : read());
export const meetingModeOnServer = (): boolean => false;

export function subscribeMeetingMode(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setMeetingMode(on: boolean) {
  current = on;
  apply(on);
  try {
    localStorage.setItem(KEY, on ? 'reuniao' : 'normal');
  } catch {}
  listeners.forEach(listener => listener());
}

export const toggleMeetingMode = () => setMeetingMode(!meetingModeOn());
