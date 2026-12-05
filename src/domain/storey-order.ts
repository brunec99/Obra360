/**
 * Ordem dos pavimentos pelo nome, de baixo para cima (04/12/2026), para as telas que não têm a elevação do IFC (o
 * quantitativo de Arquivos IFC grava só o nome). Cobre a nomenclatura das obras: fundação, subsolos, térreo (com a
 * cota no nome, quando houver: "TÉRREO +3,23"), pavimentos numerados, ático, barrilete, casa de máquinas,
 * reservatório e cobertura. O prefixo de torre ("T1_", "TORRE 2 -") é ignorado. O que não for reconhecido vai para
 * o fim, pelo nome.
 */

const TIERS: [RegExp, number][] = [
  [/FUNDAC|BALDRAME|SAPATA|ESTACA|BLOCOS? DE COROAMENTO/, 0],
  [/SUB-?SOLO|^SS\s*\d/, 1],
  [/TERREO|PILOTIS|GARDEN|LAZER|PLAYGROUND|MEZANINO|SOBRELOJA|GARAGEM/, 2],
  [/\d+\s*[º°O]?\s*(PAV|ANDAR|PISO)|PAV\w*\s*\d+|PAV\w*\s*TIPO/, 3],
  [/ATICO|DUPLEX/, 4],
  [/BARRILETE/, 5],
  [/CASA\s*(DE\s*)?MAQ|MAQUINAS/, 6],
  [/RESERVATORIO|CAIXA\s*D|CX\.?\s*D/, 7],
  [/COBERTURA|TELHADO|PLATIBANDA|\bCOB\b/, 8],
];

/** [faixa, valor dentro da faixa]: compare a faixa e depois o valor. */
export function storeyRank(name: string): [number, number] {
  const n = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/^\s*(T|TORRE|BL|BLOCO)\s*\d+\s*[_\-–—\s]+/, '')
    .trim();
  const signed = /([+-])\s?(\d+(?:[.,]\d+)?)/.exec(n);
  const elevation = signed ? (signed[1] === '-' ? -1 : 1) * Number(signed[2].replace(',', '.')) : null;
  const integer = /(\d+)/.exec(n);
  for (const [pattern, tier] of TIERS) {
    if (!pattern.test(n)) continue;
    if (tier === 1) return [tier, -(integer ? Number(integer[1]) : 1)]; // subsolo 2 fica abaixo do subsolo 1
    if (tier === 2) return [tier, elevation ?? (/MEZANINO|SOBRELOJA/.test(n) ? 0.5 : 0)];
    if (tier === 3) {
      const floor = /(\d+)\s*[º°O]?\s*(PAV|ANDAR|PISO)/.exec(n) ?? /PAV\w*\s*(\d+)/.exec(n);
      return [tier, floor ? Number(floor[1]) : 1];
    }
    return [tier, elevation ?? 0];
  }
  // sem palavra conhecida, mas com a cota no nome ("N +3,00"): junto do térreo, pela cota
  if (elevation !== null) return [2, elevation];
  return [9, 0];
}

export function compareStoreys(a: string, b: string): number {
  const [ta, va] = storeyRank(a),
    [tb, vb] = storeyRank(b);
  return ta - tb || va - vb || a.localeCompare(b, 'pt-BR', { numeric: true });
}
