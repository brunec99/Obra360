/**
 * Regras da medição no 3D, sem depender do three.js: servem à tela (legenda, lista de medidas) e aos testes.
 * Vieram do Orçamento 4D (app/src/viewer/medicao.ts); o desenho das medidas fica em medicao.ts.
 */

/** Onde o ponto da medição encaixou: num vértice, numa aresta ou só na superfície sob o ponteiro. */
export type Encaixe = 'vertice' | 'aresta' | 'face';

export interface XYZ {
  x: number;
  y: number;
  z: number;
}

/** Uma medida pronta, como as telas a mostram. */
export interface InfoMedida {
  id: number;
  /** distância entre os dois pontos, em metros */
  distancia: number;
  /** projeção no plano do piso */
  horizontal: number;
  /** diferença de altura */
  vertical: number;
}

/** Uma área pronta: polígono fechado clicado no modelo. */
export interface InfoArea {
  id: number;
  /** m² */
  area: number;
  /** m, com o lado que fecha o polígono */
  perimetro: number;
  vertices: number;
}

/** Distância entre dois pontos ou área de um polígono. */
export type ModoMedicao = 'distancia' | 'area';

export interface EstadoMedicao {
  medidas: InfoMedida[];
  areas: InfoArea[];
  /** o primeiro ponto da distância já foi clicado e falta o segundo */
  emAndamento: boolean;
  /** vértices do polígono de área ainda aberto (0: nenhum) */
  pontosArea: number;
}

export const COR_MEDIDA = '#c026d3';
export const CORES_ENCAIXE: Record<Encaixe, string> = { vertice: '#16a34a', aresta: '#f59e0b', face: COR_MEDIDA };

/** Até quantos pixels do ponteiro um vértice ou uma aresta "puxam" o ponto. */
export const RAIO_VERTICE_PX = 12;
export const RAIO_ARESTA_PX = 7;

/** Distância entre dois pontos do 3D e suas componentes horizontal e vertical (Y é a altura no three.js). */
export function decompor(a: XYZ, b: XYZ): Omit<InfoMedida, 'id'> {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    dz = b.z - a.z;
  return { distancia: Math.hypot(dx, dy, dz), horizontal: Math.hypot(dx, dz), vertical: Math.abs(dy) };
}

export const formatarMetros = (v: number) => `${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m`;
export const formatarArea = (v: number) => `${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m²`;

/** Vetor normal de um polígono pela fórmula de Newell, com o comprimento igual ao dobro da área. */
export function normalPoligono(p: readonly XYZ[]): XYZ {
  let x = 0,
    y = 0,
    z = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i],
      b = p[(i + 1) % p.length];
    x += (a.y - b.y) * (a.z + b.z);
    y += (a.z - b.z) * (a.x + b.x);
    z += (a.x - b.x) * (a.y + b.y);
  }
  return { x, y, z };
}

/**
 * Área de um polígono no espaço (piso, parede, laje inclinada). Pontos fora de um mesmo plano dão a área projetada
 * no plano médio, que é o que interessa para um contorno clicado à mão sobre uma superfície.
 */
export function areaPoligono(p: readonly XYZ[]): number {
  if (p.length < 3) return 0;
  const n = normalPoligono(p);
  return Math.hypot(n.x, n.y, n.z) / 2;
}

/** Soma dos lados; `fechado` inclui o lado do último ponto de volta ao primeiro. */
export function perimetro(p: readonly XYZ[], fechado = true): number {
  let total = 0;
  for (let i = 0; i + 1 < p.length; i++) total += Math.hypot(p[i + 1].x - p[i].x, p[i + 1].y - p[i].y, p[i + 1].z - p[i].z);
  if (fechado && p.length > 2) {
    const a = p[p.length - 1],
      b = p[0];
    total += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  }
  return total;
}

/**
 * Modo ortogonal: o ponto `p` anda só ao longo do eixo em que mais se afastou de `a`. Os eixos são os do prédio (a
 * vertical e as duas direções das paredes, unitários): a medida sai como altura, ou como distância perpendicular
 * entre faces, sem a componente torta de um clique fora de esquadro.
 */
export function restringirOrtogonal(a: XYZ, p: XYZ, eixos: readonly XYZ[]): XYZ {
  const d = { x: p.x - a.x, y: p.y - a.y, z: p.z - a.z };
  let eixo = eixos[0],
    componente = 0;
  for (const e of eixos) {
    const c = d.x * e.x + d.y * e.y + d.z * e.z;
    if (Math.abs(c) > Math.abs(componente)) {
      componente = c;
      eixo = e;
    }
  }
  return { x: a.x + eixo.x * componente, y: a.y + eixo.y * componente, z: a.z + eixo.z * componente };
}

export interface CandidatoEncaixe<T> {
  encaixe: Encaixe;
  /** da câmera até o ponto */
  distancia: number;
  /** na tela, do ponteiro até o ponto */
  pixels: number;
  /** modelo de onde veio (só a identidade importa) */
  modelo: unknown;
  valor: T;
}

/**
 * Escolhe o ponto da medição entre os encaixes devolvidos por cada modelo: um vértice perto do ponteiro, senão uma
 * aresta, senão a superfície mais próxima. Vértice ou aresta escondidos atrás dessa superfície não valem. Os do mesmo
 * modelo já chegam filtrados pelo Fragments (só os que ficam na frente do plano atingido). Os de outro modelo valem só
 * se estiverem mais perto da câmera que ela, com 2 cm de folga para o que encosta na superfície.
 */
export function escolherEncaixe<T>(candidatos: readonly CandidatoEncaixe<T>[]): CandidatoEncaixe<T> | null {
  let face: CandidatoEncaixe<T> | null = null;
  for (const c of candidatos) if (c.encaixe === 'face' && (!face || c.distancia < face.distancia)) face = c;
  const aVista = (c: CandidatoEncaixe<T>) => !face || c.modelo === face.modelo || c.distancia <= face.distancia + 0.02;
  for (const [encaixe, raio] of [
    ['vertice', RAIO_VERTICE_PX],
    ['aresta', RAIO_ARESTA_PX],
  ] as const) {
    let melhor: CandidatoEncaixe<T> | null = null;
    for (const c of candidatos) {
      if (c.encaixe === encaixe && c.pixels <= raio && aVista(c) && (!melhor || c.pixels < melhor.pixels)) melhor = c;
    }
    if (melhor) return melhor;
  }
  return face;
}
