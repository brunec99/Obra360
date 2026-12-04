import type { LinkType } from '@/domain/entities';

/** Lista suspensa da coluna Predecessoras do médio prazo (04/12/2026, pedido do Jorge: "não ter que
 * ficar rodando o MP" atrás do número da linha). A célula continua sendo texto no formato do Project
 * (`3;5II+2 dias`); a lista só escreve nele. Estas funções tratam o texto; o desenho fica em
 * `predecessor-popover.tsx`. */

/** Tarefa que pode ser escolhida: o Id da linha (posição na lista, o número que a célula usa), o nome,
 * se é resumo e o nível do recuo, para a lista mostrar a estrutura como a grade. */
export interface LinkOption {
  number: number;
  name: string;
  summary: boolean;
  level: number;
}

const SEPARATOR = /[;,]/;
const searchKey = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const leadingNumber = (piece: string) => {
  const match = /^\s*(\d+)/.exec(piece);
  return match ? Number(match[1]) : undefined;
};

/** O que está sendo digitado: o trecho depois do último `;` (ou `,`). Enquanto o texto for o mesmo de
 * quando a lista abriu ou da última escolha (`quiet`), não há busca e a lista mostra todas as tarefas. */
export function linkQuery(text: string, quiet: string | null): string {
  if (text === quiet) return '';
  return (text.split(SEPARATOR).at(-1) ?? '').trim();
}

/** Os Ids já escritos na célula, sem contar o trecho que está sendo digitado (`query`). */
export function linkedNumbers(text: string, query: string): Set<number> {
  const pieces = text.split(SEPARATOR).map(piece => piece.trim());
  if (query) pieces.pop();
  return new Set(pieces.map(leadingNumber).filter((n): n is number => n !== undefined));
}

/** Inclui ou tira o Id `number` do texto da célula. O trecho em digitação (`query`) dá lugar à escolha;
 * um Id que já está no texto sai (com o tipo e a defasagem que tinha). O tipo TI, padrão do Project,
 * sai só como o número. */
export function toggleLink(text: string, number: number, type: LinkType, query: string): string {
  const pieces = text
    .split(SEPARATOR)
    .map(piece => piece.trim())
    .filter(Boolean);
  if (query && pieces.at(-1) === query) pieces.pop();
  const at = pieces.findIndex(piece => leadingNumber(piece) === number);
  if (at >= 0) pieces.splice(at, 1);
  else pieces.push(`${number}${type === 'TI' ? '' : type}`);
  return pieces.join(';');
}

/** As tarefas que combinam com o que foi digitado: começando por algarismos, o Id que começa por eles
 * (`1` acha 1, 10–19, 100…); em qualquer caso, o nome que contém todas as palavras, sem acento e sem
 * diferença de maiúscula. A ordem é a da grade. */
export function filterLinkOptions<T extends LinkOption>(options: readonly T[], query: string): T[] {
  const digits = /^\d+/.exec(query)?.[0];
  const words = searchKey(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [...options];
  return options.filter(option => {
    if (digits && String(option.number).startsWith(digits)) return true;
    const key = searchKey(option.name);
    return words.every(word => key.includes(word));
  });
}
