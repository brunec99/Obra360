import { cleanStockText, roundQuantity, STOCK_LIMITS, stockKey, type StockId, type StockLocal } from './stock';
import type { SiengeBudget } from './sienge-budget';

/** A saída bipada da aba 2.5 vira movimento de estoque no Sienge (30/11/2026, decisão do dono do produto).
 *
 * - Só a SAÍDA é lançada: `POST /stock-movements`, um movimento por lote bipado. A entrada nasce da nota
 *   fiscal de compra, no Sienge, e o ajuste de contagem não existe na API.
 * - O tipo de movimento e o documento não têm rota de consulta no Sienge: a lista oferecida na tela sai dos
 *   movimentos de SAÍDA já lidos da obra (`stockExitTypes`), com o documento mais usado de cada tipo. O
 *   padrão é o tipo chamado "Consumo". O número do movimento é gerado pelo Sienge (`movementNumber` não vai).
 * - O estoque do Sienge é por insumo + detalhe + marca: a saída diz de qual linha sai (`StockExitLine`).
 * - A apropriação é manual: quem bipa escolhe a unidade construtiva e o item do orçamento de cada insumo
 *   (100% num item). A tela sugere o item onde o saldo do insumo está apropriado.
 *
 * Tudo aqui é puro. A rede fica em `infrastructure/integrations/sienge/stock-exit.ts` e a rota em
 * `/api/estoque/saida`. `buildStockExitPayload` é a função que monta o corpo enviado ao Sienge. */

// ----- O que a tela recebe -----

/** Um tipo de movimento de saída visto nos movimentos da obra, com o documento mais usado com ele. */
export interface StockExitType {
  /** `movementTypeId` do Sienge. */
  id: number;
  label: string;
  /** `documentId` (código do tipo de documento) mais usado nas saídas deste tipo. */
  documentId: string;
  /** Quantas saídas deste tipo há na janela lida. */
  uses: number;
}

/** Uma linha do estoque do Sienge (insumo + detalhe + marca) com saldo, já ligada ao insumo do cadastro. */
export interface StockExitLine {
  itemId: StockId;
  detailId: number | null;
  trademarkId: number | null;
  /** Detalhe e marca, para a pessoa escolher ("Tamanho G · Marca X"); vazio quando a linha não tem nenhum. */
  label: string;
  quantity: number;
  /** Unidade básica do insumo no Sienge: é a que vai no movimento. */
  unit: string;
}

/** O que a tela de bipar precisa para lançar a saída, ou o motivo de não poder. */
export type StockExitSetup =
  { available: true; types: StockExitType[]; defaultTypeId: number; lines: StockExitLine[] } | { available: false; reason: string };

export const STOCK_EXIT_NO_TYPES =
  'Esta obra não tem nenhuma saída de estoque no Sienge nos últimos 90 dias. O Obra 360 descobre o tipo de movimento e o documento pelas saídas que já existem: lance a primeira saída direto no Sienge e a bipagem fica disponível na leitura seguinte.';
export const STOCK_EXIT_NO_MOVEMENTS = 'A bipagem de saída precisa dos movimentos do Sienge para saber o tipo de movimento e o documento.';
export const STOCK_EXIT_MIGRATION = 'A bipagem de saída está indisponível: aplique a migração 0063_stock_exits.sql no banco.';

/** Chave de uma linha do estoque dentro do insumo. */
export const stockExitLineKey = (line: { detailId: number | null; trademarkId: number | null }) =>
  `${line.detailId ?? ''}|${line.trademarkId ?? ''}`;

/** Onde a saída é apropriada: unidade construtiva e item do orçamento do Sienge. */
export interface StockAppropriation {
  buildingUnitId: number;
  sheetItemId: number;
}
/** Um item do orçamento como a tela o mostra. `description` e `unitName` vêm vazios quando só se sabe o
 * código (sugestão do Sienge antes de o orçamento ser lido). */
export interface StockAppropriationOption extends StockAppropriation {
  /** Código da EAP ("03.001.001.014"). */
  code: string;
  description: string;
  /** Nome da unidade construtiva ("EDIFICAÇÃO"). */
  unitName: string;
}

export const appropriationLabel = (option: StockAppropriationOption) =>
  `${option.code || `item ${option.sheetItemId}`}${option.description ? ` · ${option.description}` : ''} (${option.unitName || `unidade construtiva ${option.buildingUnitId}`})`;

/** Resposta de GET /api/estoque/saida?workId=&itemId= (onde o saldo do insumo está apropriado no Sienge) e
 * de ?workId=&q= (busca nos itens do orçamento por código ou descrição). */
export interface StockAppropriationResponse {
  options: StockAppropriationOption[];
  /** Quantos itens casam com a busca, além dos devolvidos. Só na busca. */
  total?: number;
  /** A sugestão não pôde ser lida (a pessoa escolhe pela busca). */
  error?: string;
}

// ----- O pedido da tela -----

export interface StockExitRequestLine {
  itemId: StockId;
  detailId: number | null;
  trademarkId: number | null;
  quantity: number;
  /** Nulo: sem apropriação (obra que apropria no nível da obra). */
  appropriation: StockAppropriation | null;
}
/** Corpo de POST /api/estoque/saida?workId=. `batchId` nasce na tela junto com o lote e é a chave da
 * idempotência: o mesmo lote nunca é lançado duas vezes no Sienge. */
export interface StockExitRequest {
  batchId: string;
  movementTypeId: number;
  lines: StockExitRequestLine[];
  contractor?: string;
  localId?: string;
  note?: string;
}

/** Resposta de POST /api/estoque/saida. `duplicate`: o lote já tinha sido lançado e nada foi enviado de
 * novo. Com `?conferir=1` nada é enviado: volta `{ dryRun: true, body, warnings }` (`StockExitDryRun`). */
export interface StockExitResponse {
  status: 'sent';
  duplicate: boolean;
}
export interface StockExitDryRun {
  dryRun: true;
  body: SiengeStockExitBody;
  warnings: string[];
}
/** Corpo de erro da rota. `uncertain`: o Sienge não confirmou; conferir lá antes de qualquer novo envio. */
export interface StockExitError {
  error: string;
  uncertain?: true;
}

export const STOCK_EXIT_UNCERTAIN =
  'O Sienge não confirmou este lançamento. Confira no Sienge (Suprimentos, movimentos de estoque do centro de custo) se a saída foi lançada antes de registrar de novo: o Obra 360 não reenvia este lote sozinho.';

const fail = (message: string): never => {
  throw new Error(message);
};
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const positiveInt = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null);
const optionalId = (value: unknown, field: string): number | null =>
  value === null || value === undefined ? null : (positiveInt(value) ?? fail(`Campo inválido: ${field}.`));
const optionalText = (value: unknown, field: string): string | undefined =>
  value === undefined || value === null ? undefined : typeof value === 'string' ? value : fail(`Campo inválido: ${field}.`);

/** Confere a forma do pedido. Lança `Error` com mensagem pronta. */
export function parseStockExitRequest(body: unknown): StockExitRequest {
  if (!isRecord(body)) return fail('Pedido inválido.');
  const batchId =
    typeof body.batchId === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(body.batchId) ? body.batchId : fail('Campo inválido: batchId.');
  const movementTypeId = positiveInt(body.movementTypeId) ?? fail('Escolha o tipo de saída.');
  if (!Array.isArray(body.lines)) return fail('Campo inválido: lines.');
  const lines = body.lines.map((line): StockExitRequestLine => {
    if (!isRecord(line)) return fail('Campo inválido: lines.');
    const appropriation = line.appropriation;
    return {
      itemId: typeof line.itemId === 'string' && line.itemId ? line.itemId : fail('Campo inválido: itemId.'),
      detailId: optionalId(line.detailId, 'detailId'),
      trademarkId: optionalId(line.trademarkId, 'trademarkId'),
      quantity: typeof line.quantity === 'number' && Number.isFinite(line.quantity) ? line.quantity : fail('Campo inválido: quantity.'),
      appropriation:
        appropriation === null || appropriation === undefined
          ? null
          : isRecord(appropriation)
            ? {
                buildingUnitId: positiveInt(appropriation.buildingUnitId) ?? fail('Campo inválido: buildingUnitId.'),
                sheetItemId: positiveInt(appropriation.sheetItemId) ?? fail('Campo inválido: sheetItemId.'),
              }
            : fail('Campo inválido: appropriation.'),
    };
  });
  const request: StockExitRequest = { batchId, movementTypeId, lines };
  const contractor = optionalText(body.contractor, 'contractor');
  const localId = optionalText(body.localId, 'localId');
  const note = optionalText(body.note, 'note');
  if (contractor) request.contractor = contractor;
  if (localId) request.localId = localId;
  if (note) request.note = note;
  return request;
}

// ----- Tipos de saída, pelas saídas que a obra já tem -----

const mostUsed = (counts: Map<string, number>) => [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? '';

/** Os tipos de movimento de SAÍDA vistos nos movimentos lidos, cada um com o nome e o documento mais
 * usados, do mais para o menos frequente. `defaultTypeId`: o tipo chamado "Consumo"; sem ele, o mais
 * frequente; nulo quando a obra não tem saída na janela (a bipagem fica indisponível: não se inventa
 * código). Movimento sem tipo ou sem documento não conta. */
export function stockExitTypes(
  movements: readonly { kind: 'in' | 'out'; typeId: number | null; typeLabel: string; documentId: string }[],
): { types: StockExitType[]; defaultTypeId: number | null } {
  const seen = new Map<number, { uses: number; labels: Map<string, number>; documents: Map<string, number> }>();
  for (const move of movements) {
    const documentId = move.documentId.trim();
    if (move.kind !== 'out' || move.typeId === null || !documentId) continue;
    const entry = seen.get(move.typeId) ?? { uses: 0, labels: new Map(), documents: new Map() };
    entry.uses += 1;
    const label = cleanStockText(move.typeLabel);
    if (label) entry.labels.set(label, (entry.labels.get(label) ?? 0) + 1);
    entry.documents.set(documentId, (entry.documents.get(documentId) ?? 0) + 1);
    seen.set(move.typeId, entry);
  }
  const types = [...seen]
    .map(([id, entry]) => ({
      id,
      label: mostUsed(entry.labels) || `Tipo ${id}`,
      documentId: mostUsed(entry.documents),
      uses: entry.uses,
    }))
    .sort((a, b) => b.uses - a.uses || a.id - b.id);
  const consumo = types.find(type => stockKey(type.label) === 'consumo');
  return { types, defaultTypeId: (consumo ?? types[0])?.id ?? null };
}

// ----- O corpo enviado ao Sienge -----

/** `BuildingAppropriationItemPostDto` da especificação `stock-inventories-v1`. */
export interface SiengeStockExitAppropriation {
  buildingUnitId: number;
  sheetItemId: number;
  percentage: number;
}
/** `MovementItemPostDto`. Sem `unitPrice`: a saída sai pelo preço que o Sienge tem. */
export interface SiengeStockExitItem {
  resourceId: number;
  detailId?: number;
  trademarkId?: number;
  quantity: number;
  unitOfMeasure: string;
  buildingAppropriations?: SiengeStockExitAppropriation[];
}
/** `MovementPostDto`. Sem `movementNumber`: o número é gerado pelo Sienge. */
export interface SiengeStockExitBody {
  documentId: string;
  movementDate: string;
  movementTypeId: number;
  costCenterId: number;
  notes: string;
  items: SiengeStockExitItem[];
}

/** Limite prudente das observações do movimento (a especificação não diz o tamanho do campo). */
export const STOCK_EXIT_NOTES_MAX = 500;

/** As observações do movimento: de onde veio, quem registrou, quem retirou, onde aplicou, a observação
 * digitada e o começo do lote (para achar o registro do envio no Obra 360). */
export function stockExitNotes(input: { actorName: string; contractor: string; local: string; note: string; batchId: string }): string {
  const parts = [
    'Obra 360',
    `saída bipada por ${cleanStockText(input.actorName) || 'usuário do Obra 360'}`,
    input.contractor ? `retirado por ${input.contractor}` : '',
    input.local ? `local ${input.local}` : '',
    input.note,
    `lote ${input.batchId.slice(0, 8)}`,
  ];
  return parts.filter(Boolean).join(' · ').slice(0, STOCK_EXIT_NOTES_MAX);
}

export interface StockExitContext {
  /** Centro de custo da obra no Sienge (o código do empreendimento ligado). */
  costCenterId: number;
  /** Data do movimento (AAAA-MM-DD): hoje, em Brasília. */
  movementDate: string;
  /** Tipos de saída da obra (`stockExitTypes`). */
  types: readonly StockExitType[];
  /** Os insumos do cadastro citados no pedido. */
  items: readonly { id: StockId; name: string; active: boolean; siengeResourceId: number | null }[];
  /** As linhas da posição lida do Sienge (com saldo). */
  lines: readonly StockExitLine[];
  actorName: string;
  /** Empreiteiros do cadastro da obra. */
  contractors: readonly string[];
  locals: readonly StockLocal[];
}

/** Uma linha do lote como fica no registro do envio (auditoria). */
export interface StockExitAuditLine {
  itemId: StockId;
  name: string;
  resourceId: number;
  detailId: number | null;
  trademarkId: number | null;
  quantity: number;
  unit: string;
  appropriation: StockAppropriation | null;
}

export interface StockExitBuilt {
  body: SiengeStockExitBody;
  /** Tipo escolhido, com o documento. */
  type: StockExitType;
  contractor: string;
  localId: string | null;
  note: string;
  lines: StockExitAuditLine[];
  /** O que não bloqueia, mas o Sienge pode recusar (quantidade acima do saldo lido). */
  warnings: string[];
}

/** Monta o corpo de `POST /stock-movements` para um lote bipado, conferindo tudo o que dá para conferir
 * antes de chamar o Sienge. Lança `Error` com mensagem pronta para o usuário.
 *
 * Regras:
 * - o tipo de saída tem de ser um dos tipos da obra; o documento é o mais usado com ele;
 * - cada insumo precisa ser do Sienge (`siengeResourceId`) e ter, na posição lida, a linha (detalhe e
 *   marca) pedida: sem linha de saldo o Obra 360 não sabe a unidade nem o detalhe, e não envia;
 * - a unidade enviada é a unidade básica da posição;
 * - quantidade acima do saldo lido NÃO bloqueia (o Sienge é quem manda): vira aviso;
 * - a apropriação vai inteira (100%) no item escolhido; sem apropriação, o campo não vai;
 * - `movementNumber` nunca vai: o número é do Sienge. */
export function buildStockExitPayload(request: StockExitRequest, ctx: StockExitContext): StockExitBuilt {
  if (!request.lines.length) fail('Bipe pelo menos um insumo antes de registrar.');
  if (request.lines.length > STOCK_LIMITS.lines) fail(`Um lote aceita até ${STOCK_LIMITS.lines} insumos. Registre em partes.`);
  const type =
    ctx.types.find(entry => entry.id === request.movementTypeId) ??
    fail('Este tipo de saída não está entre os tipos de movimento de saída desta obra no Sienge. Recarregue a página.');

  const contractorText = cleanStockText(request.contractor ?? '');
  const contractor = contractorText
    ? (ctx.contractors.find(name => stockKey(name) === stockKey(contractorText)) ??
      fail('Este empreiteiro não está no cadastro da obra. Cadastre-o em Configurações da obra.'))
    : '';
  const local = request.localId
    ? (ctx.locals.find(entry => entry.id === request.localId) ?? fail('Local não encontrado na obra. Recarregue a página.'))
    : null;
  const note = cleanStockText(request.note ?? '');
  if (note.length > STOCK_LIMITS.text) fail(`Observação: até ${STOCK_LIMITS.text} caracteres.`);

  const seen = new Set<string>();
  const lines: StockExitAuditLine[] = [];
  const warnings: string[] = [];
  for (const line of request.lines) {
    const item = ctx.items.find(entry => entry.id === line.itemId) ?? fail('Insumo não encontrado no cadastro. Recarregue a página.');
    if (!item.active) fail(`${item.name} está inativo no cadastro. Peça a um administrador para reativar.`);
    const resourceId = item.siengeResourceId ?? fail(`${item.name} não é um insumo do Sienge: não tem estoque lá para dar saída.`);
    const key = `${item.id}|${stockExitLineKey(line)}`;
    if (seen.has(key)) fail(`${item.name} aparece duas vezes no lote. Junte numa linha só.`);
    seen.add(key);
    const quantity = roundQuantity(line.quantity);
    if (!(quantity > 0)) fail(`Quantidade de ${item.name}: informe um número maior que zero.`);
    if (quantity > STOCK_LIMITS.quantity) fail(`Quantidade de ${item.name} alta demais: confira o número.`);
    const stock =
      ctx.lines.find(entry => entry.itemId === item.id && stockExitLineKey(entry) === stockExitLineKey(line)) ??
      fail(
        `${item.name} não tem saldo no Sienge na última leitura${line.detailId !== null || line.trademarkId !== null ? ' para o detalhe ou a marca escolhidos' : ''}. Atualize a posição; se a nota fiscal ainda não entrou no Sienge, a saída não pode ser lançada.`,
      );
    if (!(stock.quantity > 0)) fail(`${item.name} está sem saldo no Sienge na última leitura. A saída não pode ser lançada.`);
    if (!stock.unit) fail(`${item.name} está sem unidade na posição do Sienge. Confira o cadastro do insumo no Sienge.`);
    if (quantity > stock.quantity)
      warnings.push(`${item.name}: quantidade ${quantity} acima do saldo lido no Sienge (${stock.quantity} ${stock.unit}).`);
    lines.push({
      itemId: item.id,
      name: item.name,
      resourceId,
      detailId: stock.detailId,
      trademarkId: stock.trademarkId,
      quantity,
      unit: stock.unit,
      appropriation: line.appropriation,
    });
  }

  return {
    body: {
      documentId: type.documentId,
      movementDate: ctx.movementDate,
      movementTypeId: type.id,
      costCenterId: ctx.costCenterId,
      notes: stockExitNotes({ actorName: ctx.actorName, contractor, local: local?.name ?? '', note, batchId: request.batchId }),
      items: lines.map(line => ({
        resourceId: line.resourceId,
        ...(line.detailId !== null ? { detailId: line.detailId } : {}),
        ...(line.trademarkId !== null ? { trademarkId: line.trademarkId } : {}),
        quantity: line.quantity,
        unitOfMeasure: line.unit,
        ...(line.appropriation
          ? {
              buildingAppropriations: [
                { buildingUnitId: line.appropriation.buildingUnitId, sheetItemId: line.appropriation.sheetItemId, percentage: 100 },
              ],
            }
          : {}),
      })),
    },
    type,
    contractor,
    localId: local?.id ?? null,
    note,
    lines,
    warnings,
  };
}

/** A recusa do Sienge como a tela a mostra. Quando o texto dele fala de apropriação, acrescenta o que
 * fazer: a obra cujo nível de apropriação é "obra" não aceita apropriação por item do orçamento, e o item
 * escolhido tem de ser do nível de apropriação da obra. */
export function stockExitRefusalMessage(message: string): string {
  const text = cleanStockText(message) || 'O Sienge recusou a gravação.';
  const said = /^o sienge/i.test(text) ? text : `O Sienge recusou a saída: ${text}`;
  if (!/apropria/i.test(text)) return `${said} Nada foi lançado: corrija e registre de novo.`;
  return `${said} Nada foi lançado. Se esta obra apropria no nível da obra no Sienge, ela não aceita apropriação por item: escolha "Sem apropriação" em cada insumo. Se apropria por item, escolha um item do orçamento do nível de apropriação da obra, que não esteja bloqueado.`;
}

// ----- Apropriação: itens do orçamento e sugestão -----

/** Os itens do orçamento lido do Sienge que podem receber apropriação: as folhas com o identificador
 * numérico do item (`sheetItemId`). Sem valor em reais: quem bipa não vê o orçamento, só código e descrição. */
export function appropriationOptions(budget: Pick<SiengeBudget, 'sheets' | 'lines'>): StockAppropriationOption[] {
  const unitName = new Map(budget.sheets.map(sheet => [sheet.id, sheet.description]));
  const options: StockAppropriationOption[] = [];
  for (const line of budget.lines) {
    if (line.itemId === undefined) continue;
    options.push({
      buildingUnitId: line.sheetId,
      sheetItemId: line.itemId,
      code: line.wbsCode,
      description: (line.group ? `${line.group.description} › ${line.description}` : line.description).slice(0, 200),
      unitName: unitName.get(line.sheetId) ?? '',
    });
  }
  return options;
}

export const APPROPRIATION_SEARCH_LIMIT = 40;

/** Busca nos itens do orçamento: todas as palavras digitadas têm de aparecer no código, na descrição ou no
 * nome da unidade construtiva (sem acento nem caixa). Quem começa pelo código vem primeiro. */
export function searchAppropriationOptions(
  options: readonly StockAppropriationOption[],
  q: string,
  limit = APPROPRIATION_SEARCH_LIMIT,
): { options: StockAppropriationOption[]; total: number } {
  const words = stockKey(q).split(' ').filter(Boolean).slice(0, 8);
  if (!words.length) return { options: [], total: 0 };
  const found: { option: StockAppropriationOption; byCode: boolean }[] = [];
  for (const option of options) {
    const text = stockKey(`${option.code} ${option.description} ${option.unitName}`);
    if (words.every(word => text.includes(word))) found.push({ option, byCode: option.code.startsWith(words[0]) });
  }
  found.sort((a, b) => Number(b.byCode) - Number(a.byCode));
  return { options: found.slice(0, limit).map(entry => entry.option), total: found.length };
}

/** Onde o saldo de um insumo está apropriado, de `GET /stock-inventories/{centro}/items/{insumo}/
 * building-appropriation`: `[{ buildingUnitId, sheetItemId, costEstimationItemReference, quantity }]`. Sai
 * da maior quantidade para a menor, sem repetir o item. Puro. */
export function normalizeStockAppropriations(raw: readonly unknown[]): (StockAppropriation & { code: string; quantity: number })[] {
  const byKey = new Map<string, StockAppropriation & { code: string; quantity: number }>();
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const buildingUnitId = positiveInt(entry.buildingUnitId);
    const sheetItemId = positiveInt(entry.sheetItemId);
    if (buildingUnitId === null || sheetItemId === null) continue;
    const quantity = typeof entry.quantity === 'number' && Number.isFinite(entry.quantity) ? entry.quantity : 0;
    const key = `${buildingUnitId}|${sheetItemId}`;
    const current = byKey.get(key);
    if (current) current.quantity += quantity;
    else
      byKey.set(key, {
        buildingUnitId,
        sheetItemId,
        code: typeof entry.costEstimationItemReference === 'string' ? entry.costEstimationItemReference.trim() : '',
        quantity,
      });
  }
  return [...byKey.values()].sort((a, b) => b.quantity - a.quantity);
}

/** As sugestões com a descrição do orçamento, quando ele já foi lido (`options`); sem ele, só o código. */
export function describeAppropriations(
  suggestions: readonly (StockAppropriation & { code: string })[],
  options: readonly StockAppropriationOption[] | null,
): StockAppropriationOption[] {
  return suggestions.map(suggestion => {
    const known = options?.find(
      option => option.buildingUnitId === suggestion.buildingUnitId && option.sheetItemId === suggestion.sheetItemId,
    );
    return (
      known ?? {
        buildingUnitId: suggestion.buildingUnitId,
        sheetItemId: suggestion.sheetItemId,
        code: suggestion.code,
        description: '',
        unitName: options?.find(option => option.buildingUnitId === suggestion.buildingUnitId)?.unitName ?? '',
      }
    );
  });
}
