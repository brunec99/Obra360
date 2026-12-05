/**
 * Modelos IFC que vivem no Orçamento 4D e aparecem no Modelo federado do Obra 360.
 *
 * O Orçamento 4D guarda os modelos no schema `orcamento` do mesmo banco (takt-hub): uma linha por modelo
 * em `modelos_ifc`, os elementos em `elementos_ifc` e a geometria convertida (Fragments) em partes de 2 MB em
 * `geometrias`. O Obra 360 só lê: nada é copiado nem gravado lá. Aqui ficam as regras puras dessa leitura
 * (qual obra de lá corresponde à obra daqui, o que conta como modelo pronto, conferência dos parâmetros);
 * quem fala com o banco é `src/infrastructure/orcamento/ifc-models.ts`.
 */

export interface OrcamentoObra {
  id: string;
  name: string;
}

/** Um modelo do Orçamento 4D como a tela precisa: uma disciplina, uma revisão, a geometria em partes. */
export interface OrcamentoModel {
  id: string;
  discipline: string;
  file: string;
  /** Sobe a cada reenvio do IFC no Orçamento 4D; a geometria em cache no navegador vale por revisão. */
  revision: number;
  /** Partes da geometria no banco; 0 quando o modelo ainda não tem geometria gravada. */
  parts: number;
  /** Tamanho da geometria convertida, em bytes (0 se desconhecido). */
  byteSize: number;
  elements: number;
  /** Elementos por grupo (Parede, Laje, Pilar...), como o Orçamento 4D os conta na leitura do IFC. */
  groups: Record<string, number>;
}

/** O elemento clicado no 3D, com as propriedades do tipo já somadas às dele. */
export interface OrcamentoElement {
  expressId: number;
  globalId: string | null;
  ifcClass: string;
  name: string | null;
  typeName: string | null;
  storey: string | null;
  materials: string[];
  classifications: string[];
  /** Quantidades que vieram no IFC (Qto_*). */
  ifcQuantities: Record<string, number>;
  /** Quantidades calculadas pela geometria na leitura do arquivo. */
  geometryQuantities: Record<string, number>;
  properties: Record<string, string | number | boolean>;
  /** Linhas do orçamento a que o elemento está ligado no Orçamento 4D (null: não consultado). */
  budget?: OrcamentoElementBudget | null;
}

/** Nome sem acento, caixa nem espaços sobrando: "Tauá " e "taua" são a mesma obra. */
export function normalizeObraName(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * A obra do Orçamento 4D que corresponde à obra do Obra 360: mesmo nome (sem acento nem caixa).
 * Obra privada de lá (`orcamento.obras_privadas`) nunca casa: é de quem a criou, não da equipe da obra.
 * Dois empreendimentos com o mesmo nome também não casam: não há como saber qual é o certo.
 */
export function matchOrcamentoObra(
  workName: string,
  obras: readonly { id: string; nome: string }[],
  privateIds: Iterable<string>,
): OrcamentoObra | null {
  const target = normalizeObraName(workName);
  if (!target) return null;
  const hidden = new Set(privateIds);
  const found = obras.filter(obra => !hidden.has(obra.id) && normalizeObraName(obra.nome) === target);
  return found.length === 1 ? { id: found[0].id, name: found[0].nome } : null;
}

export interface OrcamentoModelRow {
  id: string;
  disciplina: string | null;
  arquivo: string | null;
  status: string | null;
  revisao: number | null;
  geometria_partes: number | null;
  fragments_tamanho: number | null;
  total_elementos: number | null;
  contagem?: unknown;
}

/** `{ "Parede": 12, ... }` vindo do banco: só contagens inteiras positivas. */
function counts(value: unknown): Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(
      (entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isInteger(entry[1]) && entry[1] > 0,
    ),
  );
}

/** Só modelo pronto entra na lista; em processamento ou com erro de leitura fica de fora. */
export function toOrcamentoModels(rows: readonly OrcamentoModelRow[]): OrcamentoModel[] {
  return rows
    .filter(row => row.status === 'pronto')
    .map(row => ({
      id: row.id,
      discipline: row.disciplina?.trim() || row.arquivo?.trim() || 'Modelo',
      file: row.arquivo?.trim() || '',
      revision: Number(row.revisao) || 1,
      parts: Math.max(0, Number(row.geometria_partes) || 0),
      byteSize: Math.max(0, Number(row.fragments_tamanho) || 0),
      elements: Math.max(0, Number(row.total_elementos) || 0),
      groups: counts(row.contagem),
    }))
    .sort((a, b) => a.discipline.localeCompare(b.discipline, 'pt-BR', { numeric: true }) || a.file.localeCompare(b.file, 'pt-BR'));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: string) => UUID.test(value);

/** Inteiro não negativo vindo da URL; null para qualquer outra coisa ("", "1.5", "-1", "abc"). */
export function parseIndex(value: string | null): number | null {
  if (!value || !/^\d{1,9}$/.test(value)) return null;
  return Number(value);
}

/**
 * A parte pedida existe na revisão atual do modelo? A tela pede sempre a revisão que acabou de listar; se o
 * modelo foi reenviado nesse meio-tempo, as partes antigas já foram apagadas e a tela precisa recarregar a lista.
 */
export function partRequestProblem(model: { revision: number; parts: number }, revision: number, part: number): string | null {
  if (!model.parts) return 'Este modelo ainda não tem geometria no Orçamento 4D.';
  if (revision !== model.revision) return 'O modelo recebeu uma revisão nova no Orçamento 4D. Recarregue a página.';
  if (part >= model.parts) return 'Parte da geometria fora do intervalo.';
  return null;
}

/** Junta as partes da geometria, na ordem, num único arquivo. */
export function joinParts(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  return bytes;
}

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
const record = (value: unknown): Record<string, Json> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, Json>) : {};
const numbers = (value: unknown): Record<string, number> =>
  Object.fromEntries(Object.entries(record(value)).filter((entry): entry is [string, number] => typeof entry[1] === 'number'));
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);
const scalars = (value: unknown): Record<string, string | number | boolean> =>
  Object.fromEntries(
    Object.entries(record(value)).filter((entry): entry is [string, string | number | boolean] =>
      ['string', 'number', 'boolean'].includes(typeof entry[1]),
    ),
  );

/** Linha de `orcamento.elementos_ifc` (e as propriedades do tipo, se houver) no formato da tela. */
export function toOrcamentoElement(row: Record<string, unknown>, typeProps?: unknown): OrcamentoElement {
  const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : null);
  return {
    expressId: Number(row.express_id),
    globalId: text(row.global_id),
    ifcClass: text(row.ifc_classe) ?? '',
    name: text(row.nome),
    typeName: text(row.tipo_nome),
    storey: text(row.pavimento),
    materials: texts(row.materiais),
    classifications: texts(row.classificacoes),
    ifcQuantities: numbers(row.qtd_ifc),
    geometryQuantities: numbers(row.qtd_geo),
    // as propriedades da instância têm prioridade sobre as do tipo
    properties: { ...scalars(typeProps), ...scalars(row.props) },
  };
}

// ---------------------------------------------------------------------------
// Unidades, pavimentos, vínculo com o orçamento e seleção de vários elementos (04/12/2026, sugestões da
// equipe da Takt sobre o Modelo federado).
// ---------------------------------------------------------------------------

/**
 * Unidade de um quantitativo do Orçamento 4D pelo nome dele. As quantidades de lá estão sempre em SI (m, m², m³,
 * kg), tanto as do IFC (`qtd_ifc`) quanto as calculadas pela geometria (`qtd_geo`); o nome diz qual grandeza é:
 * "volume_bruto", "area_secao", "BaseQuantities.OuterSurfaceArea", "comprimento", "contagem". Sem como saber,
 * devolve '' (a tela mostra só o número).
 */
export function quantityUnit(name: string): string {
  const key = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (/volume/.test(key)) return 'm³';
  if (/area|surface/.test(key)) return 'm²';
  if (/contagem|count|quantidade/.test(key)) return 'un';
  if (/peso|massa|weight|mass/.test(key)) return 'kg';
  if (/comprimento|largura|altura|perimetro|espessura|profundidade|length|width|height|depth|perimeter|thickness/.test(key)) return 'm';
  return '';
}

/** Pavimento (IfcBuildingStorey) de um modelo do Orçamento 4D, com a elevação declarada no IFC, em metros. */
export interface OrcamentoStorey {
  modelId: string;
  name: string;
  elevation: number | null;
}

export function toOrcamentoStoreys(rows: readonly { modelo_id: unknown; nome: unknown; elevacao: unknown }[]): OrcamentoStorey[] {
  return rows
    .filter(row => typeof row.modelo_id === 'string' && typeof row.nome === 'string' && row.nome.trim())
    .map(row => ({
      modelId: row.modelo_id as string,
      name: (row.nome as string).trim(),
      elevation: typeof row.elevacao === 'number' && Number.isFinite(row.elevacao) ? row.elevacao : null,
    }));
}

/** Elevação de cada nome de pavimento (a menor entre os modelos que o têm): ordena tabelas de baixo para cima. */
export function storeyElevations(storeys: readonly OrcamentoStorey[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const storey of storeys) {
    if (storey.elevation === null) continue;
    const current = out.get(storey.name);
    if (current === undefined || storey.elevation < current) out.set(storey.name, storey.elevation);
  }
  return out;
}

/** Uma linha do orçamento a que o elemento está ligado (tabela `orcamento.vinculos`). */
export interface OrcamentoBudgetLine {
  code: string;
  description: string;
  unit: string | null;
  /** Quantidade que este elemento leva para a linha (na unidade da linha). */
  quantity: number | null;
  /** 'ifc', 'calculada' ou 'manual' */
  origin: string;
  /** Insumo do Sienge (código SNG-…) ou composição, quando a linha tem. */
  input: { code: string; description: string; unit: string | null } | null;
  composition: { code: string; description: string } | null;
}

export interface OrcamentoElementBudget {
  /** Nome do orçamento mostrado (o de versão mais alta entre os que ligam o elemento). */
  name: string;
  lines: OrcamentoBudgetLine[];
  /** Outros orçamentos da obra em que o elemento também está ligado. */
  others: string[];
}

interface BudgetLinkRow {
  quantidade?: unknown;
  origem?: unknown;
  orcamento_itens?: {
    codigo?: unknown;
    descricao?: unknown;
    unidade?: unknown;
    orcamento_id?: unknown;
    insumos?: { codigo?: unknown; descricao?: unknown; unidade?: unknown } | null;
    composicoes?: { codigo?: unknown; descricao?: unknown } | null;
  } | null;
}
interface BudgetRow {
  id: string;
  nome: string;
  versao: number;
  status: string;
}

/**
 * Linhas do orçamento do elemento, a partir dos vínculos (cada um já com a linha, o insumo e a composição) e dos
 * orçamentos da obra. Mostra só um orçamento, para a lista não repetir a mesma linha de R01, R02 e R03: o de versão
 * mais alta que não esteja arquivado (arquivado só se não houver outro). Sem vínculo, devolve null.
 */
export function toElementBudget(links: readonly BudgetLinkRow[], budgets: readonly BudgetRow[]): OrcamentoElementBudget | null {
  const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  const byId = new Map(budgets.map(budget => [budget.id, budget]));
  const linked = new Map<string, BudgetLinkRow[]>();
  for (const link of links) {
    const id = text(link.orcamento_itens?.orcamento_id);
    if (!id || !byId.has(id)) continue;
    const list = linked.get(id);
    if (list) list.push(link);
    else linked.set(id, [link]);
  }
  if (!linked.size) return null;
  const ranked = [...linked.keys()]
    .map(id => byId.get(id)!)
    .sort((a, b) => Number(a.status === 'arquivado') - Number(b.status === 'arquivado') || b.versao - a.versao);
  const chosen = ranked[0];
  const lines = linked
    .get(chosen.id)!
    .map(link => {
      const item = link.orcamento_itens!;
      const input = item.insumos && text(item.insumos.codigo) ? item.insumos : null;
      const composition = item.composicoes && text(item.composicoes.codigo) ? item.composicoes : null;
      return {
        code: text(item.codigo),
        description: text(item.descricao),
        unit: text(item.unidade) || null,
        quantity:
          typeof link.quantidade === 'number' ? link.quantidade : typeof link.quantidade === 'string' ? Number(link.quantidade) : null,
        origin: text(link.origem),
        input: input ? { code: text(input.codigo), description: text(input.descricao), unit: text(input.unidade) || null } : null,
        composition: composition ? { code: text(composition.codigo), description: text(composition.descricao) } : null,
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code, 'pt-BR', { numeric: true }));
  return { name: chosen.nome, lines, others: ranked.slice(1).map(budget => budget.nome) };
}

/** Um elemento de uma seleção (vários elementos), como o resumo e o Excel precisam. */
export interface OrcamentoElementRow {
  modelId: string;
  expressId: number;
  globalId: string | null;
  ifcClass: string;
  /** Parede, Laje, Pilar... (coluna `grupo` do Orçamento 4D) */
  group: string;
  name: string | null;
  typeName: string | null;
  storey: string | null;
  /** m³, m² e m pelas regras do Orçamento 4D: IFC quando existe, senão a geometria; parede com uma face só. */
  volume: number | null;
  area: number | null;
  length: number | null;
}

/** Soma de um quantitativo (por nome e origem) sobre os elementos da seleção. */
export interface OrcamentoQuantitySum {
  name: string;
  source: 'ifc' | 'geo';
  unit: string;
  total: number;
  items: number;
}

export interface OrcamentoSelection {
  rows: OrcamentoElementRow[];
  sums: OrcamentoQuantitySum[];
}

const finite = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

export function toElementRow(row: Record<string, unknown>): OrcamentoElementRow {
  const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : null);
  return {
    modelId: String(row.modelo_id ?? ''),
    expressId: Number(row.express_id),
    globalId: text(row.global_id),
    ifcClass: text(row.ifc_classe) ?? '',
    group: text(row.grupo) ?? 'Outros',
    name: text(row.nome),
    typeName: text(row.tipo_nome),
    storey: text(row.pavimento),
    volume: finite(row.volume),
    area: finite(row.area),
    length: finite(row.comprimento),
  };
}

/** Acumula as quantidades de um elemento (`qtd_ifc` e `qtd_geo`) nas somas por nome e origem. */
export function addQuantities(sums: Map<string, OrcamentoQuantitySum>, ifc: unknown, geo: unknown) {
  for (const [source, value] of [
    ['ifc', ifc],
    ['geo', geo],
  ] as const) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    for (const [name, amount] of Object.entries(value as Record<string, unknown>)) {
      if (typeof amount !== 'number' || !Number.isFinite(amount)) continue;
      const key = `${source}|${name}`;
      const sum = sums.get(key);
      if (sum) {
        sum.total += amount;
        sum.items++;
      } else sums.set(key, { name, source, unit: quantityUnit(name), total: amount, items: 1 });
    }
  }
}

/** Somas em ordem: as do IFC primeiro, depois as da geometria, cada grupo pelo nome. */
export function sortedSums(sums: Map<string, OrcamentoQuantitySum>): OrcamentoQuantitySum[] {
  return [...sums.values()].sort(
    (a, b) => Number(a.source === 'geo') - Number(b.source === 'geo') || a.name.localeCompare(b.name, 'pt-BR', { numeric: true }),
  );
}

/** Uma linha de resumo (por grupo, tipo ou pavimento) com as somas das três quantidades principais. */
export interface RowGroup {
  key: string;
  rows: OrcamentoElementRow[];
  volume: number;
  area: number;
  length: number;
}

/**
 * Agrupa os elementos por grupo, tipo ou pavimento. Pavimentos vão de baixo para cima pela elevação (os sem
 * elevação conhecida no fim, pelo nome); grupos e tipos, do mais numeroso para o menos.
 */
export function groupRows(
  rows: readonly OrcamentoElementRow[],
  by: 'group' | 'type' | 'storey',
  elevations: ReadonlyMap<string, number> = new Map(),
): RowGroup[] {
  const label = (row: OrcamentoElementRow) =>
    by === 'group' ? row.group : by === 'type' ? (row.typeName ?? row.name ?? '(sem tipo)') : (row.storey ?? '(sem pavimento)');
  const groups = new Map<string, RowGroup>();
  for (const row of rows) {
    const key = label(row);
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { key, rows: [], volume: 0, area: 0, length: 0 }));
    group.rows.push(row);
    group.volume += row.volume ?? 0;
    group.area += row.area ?? 0;
    group.length += row.length ?? 0;
  }
  const byName = (a: RowGroup, b: RowGroup) => a.key.localeCompare(b.key, 'pt-BR', { numeric: true });
  return [...groups.values()].sort(
    by === 'storey'
      ? (a, b) => {
          const ea = elevations.get(a.key),
            eb = elevations.get(b.key);
          if (ea !== undefined && eb !== undefined) return ea - eb || byName(a, b);
          if (ea !== undefined) return -1;
          if (eb !== undefined) return 1;
          return byName(a, b);
        }
      : (a, b) => b.rows.length - a.rows.length || byName(a, b),
  );
}

/** Teto de elementos de uma seleção: acima disso, pede para refinar o filtro (o resumo e o Excel ficariam pesados). */
export const MAX_SELECTION = 25_000;

export interface SelectionFilter {
  models: string[];
  group: string | null;
  storey: string | null;
  text: string | null;
}

export type SelectionRequest =
  { workId: string; items: Record<string, number[]>; filter?: undefined } | { workId: string; filter: SelectionFilter; items?: undefined };

/**
 * Corpo do POST da seleção: ou os elementos clicados (`items`: modelo → express_ids) ou um filtro sobre os modelos
 * ligados. Devolve a mensagem de erro em texto quando o corpo não serve.
 */
export function parseSelectionRequest(body: unknown): SelectionRequest | string {
  if (!body || typeof body !== 'object') return 'Corpo da requisição inválido.';
  const value = body as Record<string, unknown>;
  const workId = typeof value.workId === 'string' ? value.workId : '';
  if (!workId) return 'Obra não informada.';
  if (value.items !== undefined) {
    if (!value.items || typeof value.items !== 'object' || Array.isArray(value.items)) return 'Elementos inválidos.';
    const items: Record<string, number[]> = {};
    let total = 0;
    for (const [modelId, ids] of Object.entries(value.items as Record<string, unknown>)) {
      if (!isUuid(modelId) || !Array.isArray(ids)) return 'Elementos inválidos.';
      if (!ids.every(id => Number.isInteger(id) && id >= 0)) return 'Elementos inválidos.';
      const clean = [...new Set(ids as number[])];
      total += clean.length;
      if (clean.length) items[modelId] = clean;
    }
    if (total > MAX_SELECTION) return `Seleção grande demais (${total.toLocaleString('pt-BR')} elementos).`;
    return { workId, items };
  }
  const filter = value.filter as Record<string, unknown> | undefined;
  if (!filter || typeof filter !== 'object') return 'Informe os elementos ou o filtro.';
  const models = Array.isArray(filter.models) ? filter.models.filter((id): id is string => typeof id === 'string' && isUuid(id)) : [];
  if (!models.length) return 'Ligue ao menos uma disciplina para filtrar.';
  const option = (raw: unknown, max: number) => (typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, max) : null);
  return {
    workId,
    filter: {
      models: [...new Set(models)],
      group: option(filter.group, 60),
      storey: option(filter.storey, 120),
      // vírgula, parênteses e aspas têm sentido no filtro do PostgREST: ficam de fora da busca
      text: option(typeof filter.text === 'string' ? filter.text.replace(/["\\(),]/g, ' ') : null, 80),
    },
  };
}
