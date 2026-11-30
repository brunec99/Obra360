import { cleanStockCode, cleanStockText, STOCK_LIMITS, stockKey, type StockCode, type StockItem } from '../../../domain/stock';
import type { StockLookup } from '../../../application/use-cases/stock-commands';
import { siengeRequest } from './client';
import { enviarConsumo, novoContador } from './consumo';

/** Insumos do Sienge para o cadastro do Estoque (aba 2.5, 30/11/2026). O admin clica em "Importar do
 * Sienge" e os insumos do orçamento do empreendimento ligado à obra entram no cadastro da empresa
 * (`stock_items`), pela chave `sienge_code`. Cada insumo traz também o `id` numérico, o mesmo `resourceId`
 * das linhas do estoque do Sienge, gravado em `sienge_resource_id` (migração 0062).
 *
 * A rota lida é `GET /building-cost-estimations/{buildingId}/resources` (REST, 200 por página). O orçamento
 * de uma obra tem cerca de cinco mil insumos, ou seja, umas 26 chamadas pagas por leitura; por isso a
 * leitura de um empreendimento vale por 60 minutos (`StockResourceCache`).
 *
 * A leitura (`fetchStockResources`) é o único trecho com rede; o que entra e como entra
 * (`normalizeStockResources`, `planSiengeStockImport`) é puro e tem teste. */

const PAGE = 200;
/** Trava contra uma rota que ignore o `offset`: 250 páginas são 50 mil insumos. */
const MAX_PAGES = 250;
/** O "código auxiliar" do Sienge tem até 25 caracteres; a folga é só uma trava. */
const MAX_SIENGE_CODE = 40;

/** Um insumo do Sienge já no formato do cadastro. */
export interface SiengeStockResource {
  siengeCode: string;
  /** O `id` numérico do insumo no Sienge: é o `resourceId` das linhas do estoque (`stock-inventory.ts`) e
   * vai para `stock_items.sienge_resource_id` (migração 0062). Nulo quando a resposta não o traz. */
  resourceId: number | null;
  name: string;
  unit: string;
  /** Código de barras do insumo (já limpo, como o leitor entrega), ou nulo. */
  barcode: string | null;
}

const asText = (value: unknown) => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '');

/** Fica só com os materiais (`category === 'MATERIAL'`: mão de obra, equipamento e os demais tipos não vão
 * para o almoxarifado) que têm código e descrição. Insumo sem `resourceCode` é ignorado: o código é a
 * chave que liga o insumo entre as importações. Código repetido na resposta: vale o primeiro. */
export function normalizeStockResources(raw: readonly unknown[]): SiengeStockResource[] {
  const seen = new Set<string>();
  const out: SiengeStockResource[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) continue;
    const row = entry as Record<string, unknown>;
    if (row.category !== 'MATERIAL') continue;
    const siengeCode = asText(row.resourceCode).trim();
    const name = cleanStockText(asText(row.description)).slice(0, STOCK_LIMITS.name).trim();
    if (!siengeCode || siengeCode.length > MAX_SIENGE_CODE || !name || seen.has(siengeCode)) continue;
    seen.add(siengeCode);
    const barcode = cleanStockCode(asText(row.barcode));
    const resourceId = Number(row.id);
    out.push({
      siengeCode,
      resourceId: Number.isInteger(resourceId) && resourceId > 0 ? resourceId : null,
      name,
      unit: cleanStockText(asText(row.unitOfMeasure)).slice(0, STOCK_LIMITS.unit).trim() || 'un',
      barcode: barcode && barcode.length <= STOCK_LIMITS.code ? barcode : null,
    });
  }
  return out;
}

export interface SiengeStockImportPlan {
  /** Insumos novos no cadastro. */
  insert: StockItem[];
  /** Insumos que já vieram do Sienge e mudaram de nome ou de unidade lá, ou que ganharam agora uma das
   * chaves do Sienge (o código do orçamento ou o id que liga ao estoque). */
  update: StockItem[];
  /** Códigos de barras do Sienge que ainda não tinham dono. */
  codes: StockCode[];
  imported: number;
  updated: number;
  /** Materiais lidos do Sienge (com código). */
  total: number;
}

/** O nome com " (código)" no fim, sem passar do limite do cadastro. */
function nameWithCode(name: string, siengeCode: string): string {
  const suffix = ` (${siengeCode})`;
  return `${name.slice(0, STOCK_LIMITS.name - suffix.length).trim()}${suffix}`;
}

/** Decide o que a importação grava. `catalog` é o cadastro inteiro (insumos e códigos).
 * - a chave é o código do Sienge: quem já tem o código é atualizado (nome e unidade; categoria e
 *   ativo/inativo ficam como o admin deixou), quem não tem entra como insumo novo;
 * - o `resourceId` (o id numérico, que liga o insumo à linha do estoque do Sienge) é gravado junto. Se a
 *   leitura da posição já criou o insumo por esse id (ainda sem código do orçamento), é ESSE insumo que
 *   recebe o código, e não nasce um segundo. Se o id já é de outro insumo com outro código, o id fica
 *   onde está (ele é único no cadastro);
 * - o cadastro não aceita dois insumos com o mesmo nome (`stockKey`): se o nome já é de OUTRO insumo
 *   (criado à mão, ou de outro código do Sienge), o que chega ganha " (código)" no fim;
 * - o código de barras do Sienge só é ligado se ainda não tem dono.
 * O Sienge não informa o grupo do insumo nesta rota, então o insumo novo entra sem categoria. Puro. */
export function planSiengeStockImport(
  resources: readonly SiengeStockResource[],
  catalog: StockLookup,
  ctx: { actorId: string; now: string; newId: () => string },
): SiengeStockImportPlan {
  const bySiengeCode = new Map<string, StockItem>();
  const resourceOwner = new Map<number, StockItem>();
  const nameOwner = new Map<string, string>();
  for (const item of catalog.items) {
    if (item.siengeCode) bySiengeCode.set(item.siengeCode, item);
    if (item.siengeResourceId !== null) resourceOwner.set(item.siengeResourceId, item);
    nameOwner.set(stockKey(item.name), item.id);
  }
  const codeTaken = new Set(catalog.codes.map(code => code.code));
  const plan: SiengeStockImportPlan = { insert: [], update: [], codes: [], imported: 0, updated: 0, total: resources.length };

  for (const resource of resources) {
    const holder = resource.resourceId === null ? undefined : resourceOwner.get(resource.resourceId);
    const existing = bySiengeCode.get(resource.siengeCode) ?? (holder && !holder.siengeCode ? holder : undefined);
    const id = existing?.id ?? ctx.newId();
    const free = (candidate: string) => (nameOwner.get(stockKey(candidate)) ?? id) === id;
    const name = free(resource.name) ? resource.name : nameWithCode(resource.name, resource.siengeCode);
    // Até o nome com o código já é de outro insumo (alguém digitou igual): fica de fora, sem derrubar o resto.
    if (!free(name)) continue;
    const siengeResourceId =
      resource.resourceId !== null && (holder?.id ?? id) === id ? resource.resourceId : (existing?.siengeResourceId ?? null);

    let item: StockItem | undefined;
    if (!existing) {
      item = {
        id,
        name,
        unit: resource.unit,
        category: '',
        siengeCode: resource.siengeCode,
        siengeResourceId,
        active: true,
        createdBy: ctx.actorId,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      };
      plan.insert.push(item);
    } else if (
      existing.name !== name ||
      existing.unit !== resource.unit ||
      existing.siengeCode !== resource.siengeCode ||
      existing.siengeResourceId !== siengeResourceId
    ) {
      nameOwner.delete(stockKey(existing.name));
      item = { ...existing, name, unit: resource.unit, siengeCode: resource.siengeCode, siengeResourceId, updatedAt: ctx.now };
      plan.update.push(item);
    }
    nameOwner.set(stockKey(name), id);
    if (item && siengeResourceId !== null) resourceOwner.set(siengeResourceId, item);

    if (resource.barcode && !codeTaken.has(resource.barcode)) {
      codeTaken.add(resource.barcode);
      plan.codes.push({ code: resource.barcode, itemId: id, createdBy: ctx.actorId, createdAt: ctx.now });
    }
  }
  plan.imported = plan.insert.length;
  plan.updated = plan.update.length;
  return plan;
}

/** Lê todos os insumos do orçamento de um empreendimento, página a página, e devolve só os materiais. Usa o
 * cliente de sempre (intervalo entre chamadas, novas tentativas na leitura) e conta o consumo na origem
 * `estoque`. */
export async function fetchStockResources(buildingId: number): Promise<SiengeStockResource[]> {
  const contador = novoContador('estoque');
  try {
    const all: unknown[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const { body } = await siengeRequest(contador, `/building-cost-estimations/${buildingId}/resources`, {
        query: { limit: PAGE, offset: page * PAGE },
      });
      const read = body as { results?: unknown; resultSetMetadata?: { count?: unknown } } | null;
      const results = Array.isArray(read?.results) ? read.results : [];
      all.push(...results);
      const count = Number(read?.resultSetMetadata?.count);
      if (results.length < PAGE || (Number.isFinite(count) && all.length >= count)) break;
    }
    return normalizeStockResources(all);
  } finally {
    await enviarConsumo(contador);
  }
}

/** Intervalo mínimo entre duas leituras dos insumos de um mesmo empreendimento. São cerca de 26 chamadas
 * pagas por leitura e a cota da empresa no Sienge está apertada; o cadastro de insumos muda pouco. */
export const STOCK_RESOURCES_MIN_INTERVAL_MS = 60 * 60 * 1000;

export interface StockResourcesRead {
  resources: SiengeStockResource[];
  /** `true`: o Sienge foi lido agora. `false`: a leitura foi recusada por ter sido feita há pouco, e os
   * insumos são os da última leitura. */
  fresh: boolean;
  /** Quando o Sienge pode ser lido de novo (ISO). */
  nextReadAt: string;
}

/** Guarda a última leitura de cada empreendimento e junta pedidos simultâneos numa leitura só, no molde
 * do `BudgetCache`. Dentro da janela o pedido não vai ao Sienge: recebe a última leitura (a rota grava de
 * novo no cadastro, o que é barato e conserta uma gravação que falhou) e o `nextReadAt`. */
// shortcut: janela na memória de um processo (o container de produção é um só); evoluir para Redis ou
// banco se o Obra 360 passar a rodar com mais de uma réplica, senão cada uma lê o Sienge por conta própria.
export class StockResourceCache {
  private readonly last = new Map<number, { at: number; resources: SiengeStockResource[] }>();
  private readonly pending = new Map<number, Promise<SiengeStockResource[]>>();

  constructor(
    private readonly read: (buildingId: number) => Promise<SiengeStockResource[]> = fetchStockResources,
    private readonly now: () => number = Date.now,
    private readonly minIntervalMs = STOCK_RESOURCES_MIN_INTERVAL_MS,
  ) {}

  private nextReadAt(at: number) {
    return new Date(at + this.minIntervalMs).toISOString();
  }

  /** Última leitura se ainda está na janela; senão lê de novo. Erro não fica guardado. */
  async get(buildingId: number): Promise<StockResourcesRead> {
    const cached = this.last.get(buildingId);
    if (cached && this.now() - cached.at < this.minIntervalMs)
      return { resources: cached.resources, fresh: false, nextReadAt: this.nextReadAt(cached.at) };

    let reading = this.pending.get(buildingId);
    if (!reading) {
      reading = this.read(buildingId).then(
        resources => {
          this.last.set(buildingId, { at: this.now(), resources });
          this.pending.delete(buildingId);
          return resources;
        },
        cause => {
          this.pending.delete(buildingId);
          throw cause;
        },
      );
      this.pending.set(buildingId, reading);
    }
    const resources = await reading;
    return { resources, fresh: true, nextReadAt: this.nextReadAt(this.last.get(buildingId)?.at ?? this.now()) };
  }
}
