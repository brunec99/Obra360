/**
 * Níveis (pavimentos) no 3D do Modelo federado, sem depender do three.js: servem ao viewer, à tela e aos testes.
 *
 * A elevação de cada pavimento vem do IFC (`orcamento.pavimentos_ifc.elevacao`), mas o 3D não guarda os pavimentos
 * (o arquivo convertido leva só os elementos) e a altura no 3D pode estar deslocada da elevação do IFC (ponto base
 * do projeto, elevação do edifício). O deslocamento de cada modelo sai das lajes: o topo das lajes coincide com a
 * elevação dos pavimentos, então o deslocamento que faz mais pavimentos baterem com o topo de alguma laje é o certo.
 */

export interface PavimentoDoModelo {
  nome: string;
  elevacao: number;
}

/** Um nível desenhado no 3D: altura na cena (y) e o nome e a elevação vindos do IFC. */
export interface Nivel {
  nome: string;
  /** altura no 3D, em metros */
  y: number;
  /** elevação declarada no IFC, em metros (a do nome escolhido) */
  elevacao: number;
}

/**
 * Deslocamento (altura no 3D − elevação do IFC) que faz mais pavimentos distintos coincidirem com o topo de alguma
 * laje, com `tolerancia` (m). Empate: o de menor módulo (um pavimento acima ou abaixo também encaixa quase tudo
 * quando o pé-direito é constante). Precisa encaixar ao menos dois pavimentos (ou o único que houver); senão, null.
 */
export function calibrarDeslocamento(topos: readonly number[], elevacoes: readonly number[], tolerancia = 0.03): number | null {
  const niveis = [...new Set(elevacoes.filter(Number.isFinite).map(e => Math.round(e * 1000) / 1000))];
  const lajes = topos.filter(Number.isFinite).sort((a, b) => a - b);
  if (!niveis.length || !lajes.length) return null;
  // candidatos: diferenças topo − elevação, em centímetros, das mais frequentes
  const votos = new Map<number, number>();
  for (const t of lajes)
    for (const e of niveis) {
      const k = Math.round((t - e) * 100);
      votos.set(k, (votos.get(k) ?? 0) + 1);
    }
  const candidatos = [...votos]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 60)
    .map(([k]) => k / 100);
  const temLaje = (y: number) => {
    // busca binária do topo mais próximo
    let lo = 0,
      hi = lajes.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (lajes[mid] < y) lo = mid + 1;
      else hi = mid;
    }
    return Math.abs(lajes[lo] - y) <= tolerancia || (lo > 0 && Math.abs(lajes[lo - 1] - y) <= tolerancia);
  };
  let melhor: { d: number; encaixes: number } | null = null;
  for (const d of candidatos) {
    const encaixes = niveis.filter(e => temLaje(e + d)).length;
    if (!melhor || encaixes > melhor.encaixes || (encaixes === melhor.encaixes && Math.abs(d) < Math.abs(melhor.d)))
      melhor = { d, encaixes };
  }
  if (!melhor || melhor.encaixes < Math.min(2, niveis.length)) return null;
  return melhor.d;
}

/**
 * Junta os pavimentos de todos os modelos num nível por altura: arquitetura e estrutura costumam ter o mesmo
 * pavimento poucos centímetros um do outro (piso acabado e laje), e torres com nomes próprios repetem a elevação
 * ("T1_2 PAV", "T2_2 PAV"). Dentro de `tolerancia` (m), vale o nome do modelo de menor `prioridade` (arquitetura
 * antes da estrutura); com dois nomes do mesmo modelo, os dois aparecem.
 */
export function agruparNiveis(
  itens: readonly { nome: string; y: number; elevacao: number; prioridade: number }[],
  tolerancia = 0.25,
): Nivel[] {
  const ordenados = [...itens].filter(i => Number.isFinite(i.y)).sort((a, b) => a.y - b.y || a.prioridade - b.prioridade);
  const grupos: (typeof ordenados)[] = [];
  for (const item of ordenados) {
    const atual = grupos[grupos.length - 1];
    if (atual && item.y - atual[0].y <= tolerancia) atual.push(item);
    else grupos.push([item]);
  }
  return grupos.map(grupo => {
    const prioridade = Math.min(...grupo.map(i => i.prioridade));
    const escolhidos = grupo.filter(i => i.prioridade === prioridade);
    const nomes = [...new Set(escolhidos.map(i => i.nome))].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
    return {
      nome: nomes.length > 2 ? `${nomes.slice(0, 2).join(' · ')} +${nomes.length - 2}` : nomes.join(' · '),
      y: escolhidos[0].y,
      elevacao: escolhidos[0].elevacao,
    };
  });
}

/** Prioridade do nome do nível pela disciplina do modelo: arquitetura, depois estrutura, depois as demais. */
export function prioridadeDaDisciplina(disciplina: string): number {
  const d = disciplina.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (/arquitet/.test(d)) return 0;
  if (/estrutur/.test(d)) return 1;
  return 2;
}

/** Folga abaixo do nível de baixo, para a laje do piso entrar no recorte. */
export const FOLGA_PISO = 0.3;
/** Folga abaixo do nível seguinte ao de cima: o recorte passa logo abaixo do piso dele (a laje fica aberta por cima). */
export const FOLGA_TETO = 0.02;

/**
 * Altura do recorte que mostra inteiros os pavimentos de `de` a `ate` (índices em `niveis`, de baixo para cima):
 * do piso de `de`, com a laje, até logo abaixo do piso do nível seguinte a `ate` (ou o topo do modelo). O resultado
 * fica dentro de [base, topo], os limites do modelo.
 */
export function faixaDosNiveis(niveis: readonly Nivel[], de: number, ate: number, base: number, topo: number): [number, number] {
  const i = Math.max(0, Math.min(de, ate)),
    j = Math.min(niveis.length - 1, Math.max(de, ate));
  const min = Math.max(base, niveis[i].y - FOLGA_PISO);
  const max = j + 1 < niveis.length ? Math.min(topo, niveis[j + 1].y - FOLGA_TETO) : topo;
  return [min, Math.max(max, min + 0.05)];
}

export const formatarElevacao = (v: number) =>
  `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
