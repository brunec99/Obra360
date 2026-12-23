/** Menu do botão direito (22/12/2026, modelo "Menu do botão direito", regras 1 a 16): a parte sem tela, que dá
 * para testar sem navegador. A tela fica em `src/modules/layout/context-menu.tsx`. */

/** Uma linha do menu. `false`, `null` e `undefined` entram para as telas montarem a lista com `cond && item`. */
export type MenuLine<T> = T | { type: 'separator' } | false | null | undefined;

/** Tira as linhas vazias e os separadores sobrando: no começo, no fim e dois seguidos. Assim cada tela escreve
 * a lista inteira, com as condições no lugar, sem se preocupar com o separador de um grupo que sumiu (regra 6). */
export function compactMenu<T extends object>(lines: readonly MenuLine<T>[]): Array<T | { type: 'separator' }> {
  const out: Array<T | { type: 'separator' }> = [];
  for (const line of lines) {
    if (!line) continue;
    const separator = 'type' in line && line.type === 'separator';
    if (separator && (out.length === 0 || isSeparator(out[out.length - 1]))) continue;
    out.push(line);
  }
  while (out.length && isSeparator(out[out.length - 1])) out.pop();
  return out;
}

const isSeparator = (line: object) => 'type' in line && (line as { type?: unknown }).type === 'separator';

export interface Box {
  width: number;
  height: number;
}

/** Onde o menu abre: no ponto do clique, virando para a esquerda ou para cima quando não cabe, e nunca fora da
 * tela (regra 9). Menu mais alto que a janela fica preso à margem de cima; quem o desenha põe a rolagem. */
export function placeMenu(point: { x: number; y: number }, menu: Box, viewport: Box, margin = 8): { left: number; top: number } {
  const maxLeft = Math.max(margin, viewport.width - margin - menu.width);
  const maxTop = Math.max(margin, viewport.height - margin - menu.height);
  let left = point.x;
  if (left + menu.width > viewport.width - margin) left = point.x - menu.width;
  let top = point.y;
  if (top + menu.height > viewport.height - margin) top = point.y - menu.height;
  return { left: clamp(left, margin, maxLeft), top: clamp(top, margin, maxTop) };
}

/** O submenu abre à direita da linha que o chama, um pouco por cima da borda; sem espaço, abre à esquerda do
 * menu. Na vertical começa na altura da linha e sobe o que precisar para caber. */
export function placeSubmenu(
  row: { left: number; right: number; top: number },
  menu: Box,
  viewport: Box,
  margin = 8,
): { left: number; top: number } {
  const overlap = 4;
  let left = row.right - overlap;
  if (left + menu.width > viewport.width - margin) left = row.left - menu.width + overlap;
  const top = row.top - overlap;
  return {
    left: clamp(left, margin, Math.max(margin, viewport.width - margin - menu.width)),
    top: clamp(top, margin, Math.max(margin, viewport.height - margin - menu.height)),
  };
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** Atalho escrito como o teclado da pessoa mostra (regra 8). As telas escrevem com `+`: "Mod" é Ctrl no Windows e
 * ⌘ no Mac (para atalho que aceita os dois); "Ctrl", "Alt" e "Shift" viram ⌃, ⌥ e ⇧ no Mac. */
export function formatShortcut(shortcut: string, mac: boolean): string {
  if (!mac) return shortcut.replace(/\bMod\b/g, 'Ctrl');
  const symbols: Record<string, string> = { Mod: '⌘', Cmd: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧' };
  const parts = shortcut.split('+');
  // "Alt+Shift+↑↓" vira "⌥⇧↑↓"; uma tecla com "+" dentro (o "+" do zoom) fica como está.
  if (parts.some(part => part === '')) return shortcut;
  const keys = parts.map(part => symbols[part] ?? part);
  // Gesto escrito por extenso ("Mod+clique" da LOB) fica "⌘+clique": colado, "⌘clique" não se lê.
  const gesture = /^\p{Ll}{2,}$/u.test(keys[keys.length - 1]);
  return gesture && keys.length > 1 ? `${keys.slice(0, -1).join('')}+${keys[keys.length - 1]}` : keys.join('');
}

/** Primeiro item habilitado a partir de `from`, andando `step` (1 desce, -1 sobe) e dando a volta (regra 9). */
export function nextEnabled(disabled: readonly boolean[], from: number, step: 1 | -1): number {
  const count = disabled.length;
  if (!count) return -1;
  for (let i = 1; i <= count; i += 1) {
    const index = (((from + step * i) % count) + count) % count;
    if (!disabled[index]) return index;
  }
  return -1;
}
