import {
  cleanStockCode,
  cleanStockText,
  roundQuantity,
  STOCK_ADMIN_ONLY_MESSAGE,
  STOCK_LIMITS,
  stockKey,
  type StockApplied,
  type StockCode,
  type StockCommand,
  type StockData,
  type StockItem,
  type StockMinimum,
} from '../../domain/stock';

/** Regras da aba 2.5, Estoque (30/11/2026). Mesmo desenho do histograma (`headcount-commands.ts`): o comando
 * chega como JSON, `parseStockCommand` confere a forma, `planStockCommand` aplica as regras e devolve só o
 * que gravar. Puro, sem banco: a rota carrega, planeja e aplica. Toda recusa sai como erro com mensagem
 * pronta para o usuário.
 *
 * Diferença para os outros módulos: o cadastro de insumos é da empresa, não da obra. Por isso o plano
 * recebe, além do estoque da obra, um `StockLookup` com as linhas do cadastro que o comando cita
 * (`stockCommandNeeds` diz à rota quais buscar).
 *
 * Desde a saída pelo Sienge (30/11/2026) os comandos são só os do que é do Obra 360: cadastro de insumos,
 * códigos de barras e mínimo por obra. `register_batch` e `adjust_item`, que gravavam saldo próprio, foram
 * removidos. */

/** O que a rota precisa buscar no cadastro antes de planejar: insumos por id, por nome (chave `stockKey`)
 * e donos de códigos. */
export interface StockNeeds {
  itemIds: string[];
  nameKeys: string[];
  codes: string[];
}

/** As linhas do cadastro (de qualquer obra) que o comando cita. */
export interface StockLookup {
  items: StockItem[];
  codes: StockCode[];
}

export interface StockContext {
  actorId: string;
  /** Instante ISO da gravação. */
  now: string;
  newId: () => string;
  /** Administrador: pode alterar o cadastro e desligar código. */
  canManage: boolean;
}

/** O que um comando grava: só cadastro, códigos e mínimo. Nenhum comando grava movimentação nem saldo (a
 * saída bipada é lançada no Sienge, por `/api/estoque/saida`). */
export interface StockMutation {
  workId: string;
  items: { insert: StockItem[]; update: StockItem[] };
  codes: { insert: StockCode[]; delete: string[] };
  minimums: { upsert: StockMinimum[]; delete: string[] };
  /** Insumos e códigos já existentes que a obra passa a enxergar (o insumo bipado pela primeira vez). */
  touched: StockLookup;
}

/** Movimentam quem tem o módulo e não é do papel consulta (a rota confere o módulo; aqui, o papel). */
export const canWriteStock = (profile: { role?: string } | null | undefined): boolean => !!profile && profile.role !== 'viewer';
export const canManageStock = (profile: { role?: string } | null | undefined): boolean => profile?.role === 'admin';

const fail = (message: string): never => {
  throw new Error(message);
};
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, field: string): string => (typeof value === 'string' ? value : fail(`Campo inválido: ${field}.`));
const optionalText = (value: unknown, field: string): string | undefined =>
  value === undefined || value === null ? undefined : text(value, field);
const number = (value: unknown, field: string): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fail(`Campo inválido: ${field}.`);
const defined = <T extends object>(object: T): T =>
  Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined)) as T;

export function parseStockCommand(body: unknown): StockCommand {
  if (!isRecord(body)) return fail('Comando inválido.');
  switch (body.type) {
    case 'create_item':
      return defined({
        type: 'create_item' as const,
        name: text(body.name, 'name'),
        unit: text(body.unit, 'unit'),
        category: optionalText(body.category, 'category'),
        code: optionalText(body.code, 'code'),
      });
    case 'update_item':
      if (typeof body.active !== 'boolean') return fail('Campo inválido: active.');
      return {
        type: 'update_item',
        itemId: text(body.itemId, 'itemId'),
        name: text(body.name, 'name'),
        unit: text(body.unit, 'unit'),
        category: text(body.category, 'category'),
        active: body.active,
      };
    case 'link_code':
      return { type: 'link_code', itemId: text(body.itemId, 'itemId'), code: text(body.code, 'code') };
    case 'unlink_code':
      return { type: 'unlink_code', code: text(body.code, 'code') };
    case 'set_minimum':
      return {
        type: 'set_minimum',
        itemId: text(body.itemId, 'itemId'),
        minQuantity: body.minQuantity === null ? null : number(body.minQuantity, 'minQuantity'),
      };
    default:
      return fail('Comando desconhecido.');
  }
}

/** O que buscar no cadastro para planejar o comando. */
export function stockCommandNeeds(command: StockCommand): StockNeeds {
  const needs: StockNeeds = { itemIds: [], nameKeys: [], codes: [] };
  switch (command.type) {
    case 'set_minimum':
      needs.itemIds = [command.itemId];
      break;
    case 'create_item':
      needs.nameKeys = [stockKey(command.name)];
      if (command.code) needs.codes = [cleanStockCode(command.code)];
      break;
    case 'update_item':
      needs.itemIds = [command.itemId];
      needs.nameKeys = [stockKey(command.name)];
      break;
    case 'link_code':
      needs.itemIds = [command.itemId];
      needs.codes = [cleanStockCode(command.code)];
      break;
    case 'unlink_code':
      needs.codes = [cleanStockCode(command.code)];
      break;
  }
  return needs;
}

function checkItemFields(nameRaw: string, unitRaw: string, categoryRaw: string) {
  const name = cleanStockText(nameRaw);
  const unit = cleanStockText(unitRaw);
  const category = cleanStockText(categoryRaw);
  if (!name) fail('Informe o nome do insumo.');
  if (name.length > STOCK_LIMITS.name) fail(`Nome do insumo: até ${STOCK_LIMITS.name} caracteres.`);
  if (!unit) fail('Informe a unidade do insumo.');
  if (unit.length > STOCK_LIMITS.unit) fail(`Unidade: até ${STOCK_LIMITS.unit} caracteres.`);
  if (category.length > STOCK_LIMITS.category) fail(`Categoria: até ${STOCK_LIMITS.category} caracteres.`);
  return { name, unit, category };
}

function checkCode(raw: string): string {
  const code = cleanStockCode(raw);
  if (!code) fail('Informe o código.');
  if (code.length > STOCK_LIMITS.code) fail(`Código: até ${STOCK_LIMITS.code} caracteres.`);
  return code;
}

function checkQuantity(value: number, label = 'Quantidade'): number {
  const quantity = roundQuantity(value);
  if (!(quantity > 0)) fail(`${label}: informe um número maior que zero.`);
  if (quantity > STOCK_LIMITS.quantity) fail(`${label} acima de ${STOCK_LIMITS.quantity.toLocaleString('pt-BR')}: confira o número.`);
  return quantity;
}

const emptyMutation = (workId: string): StockMutation => ({
  workId,
  items: { insert: [], update: [] },
  codes: { insert: [], delete: [] },
  minimums: { upsert: [], delete: [] },
  touched: { items: [], codes: [] },
});

/** Aplica as regras de um comando. `data` é o estoque da obra; `lookup`, as linhas do cadastro citadas. */
export function planStockCommand(
  data: StockData,
  lookup: StockLookup,
  command: StockCommand,
  ctx: StockContext,
  workId: string,
): StockMutation {
  const mutation = emptyMutation(workId);
  const findItem = (id: string): StockItem =>
    lookup.items.find(item => item.id === id) ?? fail('Insumo não encontrado no cadastro. Recarregue a página.');
  const touch = (item: StockItem) => {
    if (mutation.touched.items.some(i => i.id === item.id)) return;
    mutation.touched.items.push(item);
    mutation.touched.codes.push(...lookup.codes.filter(code => code.itemId === item.id));
  };
  const stamp = { createdBy: ctx.actorId, createdAt: ctx.now };

  switch (command.type) {
    case 'create_item': {
      const fields = checkItemFields(command.name, command.unit, command.category ?? '');
      const twin = lookup.items.find(item => stockKey(item.name) === stockKey(fields.name));
      if (twin) fail(`Já existe o insumo "${twin.name}" no cadastro. Busque pelo nome e ligue o código a ele.`);
      const item: StockItem = {
        id: ctx.newId(),
        ...fields,
        siengeCode: null,
        siengeResourceId: null,
        active: true,
        ...stamp,
        updatedAt: ctx.now,
      };
      mutation.items.insert.push(item);
      if (command.code !== undefined) {
        const code = checkCode(command.code);
        const owner = lookup.codes.find(c => c.code === code);
        if (owner) fail('Este código já está ligado a outro insumo. Bipe de novo para usá-lo.');
        mutation.codes.insert.push({ code, itemId: item.id, ...stamp });
      }
      return mutation;
    }

    case 'update_item': {
      if (!ctx.canManage) fail(STOCK_ADMIN_ONLY_MESSAGE);
      const item = findItem(command.itemId);
      const fields = checkItemFields(command.name, command.unit, command.category);
      const twin = lookup.items.find(other => other.id !== item.id && stockKey(other.name) === stockKey(fields.name));
      if (twin) fail(`Já existe outro insumo com o nome "${twin.name}".`);
      mutation.items.update.push({ ...item, ...fields, active: command.active, updatedAt: ctx.now });
      return mutation;
    }

    case 'link_code': {
      const item = findItem(command.itemId);
      const code = checkCode(command.code);
      const owner = lookup.codes.find(c => c.code === code);
      if (owner?.itemId === item.id) fail('Este código já está ligado a este insumo.');
      if (owner) {
        const other = lookup.items.find(i => i.id === owner.itemId);
        fail(`Este código já está ligado a ${other ? `"${other.name}"` : 'outro insumo'}. Um administrador pode desligá-lo.`);
      }
      touch(item);
      mutation.codes.insert.push({ code, itemId: item.id, ...stamp });
      return mutation;
    }

    case 'unlink_code': {
      if (!ctx.canManage) fail(STOCK_ADMIN_ONLY_MESSAGE);
      const code = cleanStockCode(command.code);
      if (!lookup.codes.some(c => c.code === code)) fail('Código não encontrado. Recarregue a página.');
      mutation.codes.delete.push(code);
      return mutation;
    }

    case 'set_minimum': {
      const item = findItem(command.itemId);
      if (command.minQuantity === null || command.minQuantity <= 0) {
        mutation.minimums.delete.push(item.id);
        return mutation;
      }
      touch(item);
      mutation.minimums.upsert.push({
        workId,
        itemId: item.id,
        minQuantity: checkQuantity(command.minQuantity, 'Estoque mínimo'),
        updatedBy: ctx.actorId,
        updatedAt: ctx.now,
      });
      return mutation;
    }
  }
}

/** O que a rota devolve à tela depois de gravar. */
export function stockApplied(mutation: StockMutation): StockApplied {
  return {
    items: [...mutation.touched.items, ...mutation.items.insert, ...mutation.items.update],
    codes: { upsert: [...mutation.touched.codes, ...mutation.codes.insert], delete: mutation.codes.delete },
    minimums: mutation.minimums,
  };
}

/** O mesmo resultado que o banco terá depois da gravação: a tela aplica na hora, sem reler a obra. */
export function applyStockMutation(data: StockData, applied: StockApplied): StockData {
  const items = new Map(data.items.map(item => [item.id, item]));
  for (const item of applied.items) items.set(item.id, item);
  const removedCodes = new Set(applied.codes.delete);
  const codes = new Map(data.codes.filter(c => !removedCodes.has(c.code)).map(c => [c.code, c]));
  for (const code of applied.codes.upsert) codes.set(code.code, code);
  const removedMinimums = new Set(applied.minimums.delete);
  const minimums = new Map(data.minimums.filter(m => !removedMinimums.has(m.itemId)).map(m => [m.itemId, m]));
  for (const minimum of applied.minimums.upsert) minimums.set(minimum.itemId, minimum);
  return {
    items: [...items.values()],
    codes: [...codes.values()],
    minimums: [...minimums.values()],
    movements: data.movements,
    // A posição lida do Sienge não muda com um comando do cadastro: segue junto.
    ...(data.balances ? { balances: data.balances } : {}),
    ...(data.movementsSince ? { movementsSince: data.movementsSince } : {}),
  };
}
