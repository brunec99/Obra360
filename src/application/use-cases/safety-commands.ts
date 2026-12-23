import {
  SAFETY_RESOLVE_ONLY_MESSAGE,
  SAFETY_RESOLVE_PERMISSION,
  isSafetyConsequence,
  isSafetyProbability,
  SAFETY_LIMITS,
  safetyPhotoPaths,
  type SafetyCommand,
  type SafetyConsequence,
  type SafetyData,
  type SafetyItem,
  type SafetyPhoto,
  type SafetyProbability,
  type SafetyType,
} from '../../domain/safety';
import { leanSnapshot, mergeLeanRows } from './terminality-commands';

/** Regras da aba 6 (Segurança do trabalho), sem banco: recebe os tipos (todos, a lista é única) e os
 * apontamentos de UMA obra e devolve o que gravar. O processo é o da terminalidade
 * (`terminality-commands.ts`); quem pode gravar (TST ou admin; só concluir, quem tem a liberação) não é assunto
 * do planejador: a rota confere antes, com `canWriteSafety`, `canResolveSafety` e `assertResolveOnlyCommand`. Toda recusa de regra sai como erro com mensagem pronta para o usuário. */

export type SafetyTable = 'types' | 'items' | 'photos';
export const SAFETY_TABLES: readonly SafetyTable[] = ['types', 'items', 'photos'];

/** Registros completos (já com `updatedAt`) a inserir ou atualizar, por tabela. */
export interface SafetyRowSet {
  types: SafetyType[];
  items: SafetyItem[];
  photos: SafetyPhoto[];
}

/** O que um comando grava. O repositório aplica na ordem: apaga (filhos antes), insere (pais antes),
 * atualiza e, por último, remove os arquivos do bucket — falhar no meio deixa no máximo um arquivo
 * órfão, nunca uma linha apontando para foto que não existe. */
export interface SafetyMutation {
  /** Obra dos apontamentos e fotos gravados. Ausente só nos comandos de tipo, que são da lista única. */
  workId?: string;
  insert: SafetyRowSet;
  update: SafetyRowSet;
  delete: Record<SafetyTable, string[]>;
  /** Caminhos no bucket `seguranca` a apagar depois das linhas. */
  removeFiles: string[];
}

export interface SafetyContext {
  actorId: string;
  /** Instante ISO da gravação. */
  now: string;
  /** Data civil de hoje no fuso da obra; sem ela, vale a data UTC de `now` (a rota passa `todayInSaoPaulo()`). */
  today?: string;
  newId: () => string;
  /** importação da planilha: create_item grava origin 'planilha' e resolve_item dispensa a foto da correção */
  importing?: boolean;
}

/** Onde o comando atua: direto numa obra, num registro cuja obra a rota precisa descobrir ou na lista
 * única de tipos (sem obra; a rota exige só que a pessoa tenha acesso à obra aberta na tela). */
export type SafetyTarget = { workId: string } | { table: SafetyTable; id: string } | { global: true };

export const SAFETY_COMMAND_TYPES = [
  'create_type',
  'update_type',
  'reorder_types',
  'create_item',
  'update_item',
  'update_items',
  'add_photo',
  'delete_photo',
  'resolve_item',
  'reopen_item',
  'delete_item',
] as const satisfies readonly SafetyCommand['type'][];

/** Gravam na aba 6 quem é do tipo TST e, desde 05/11/2026 a pedido do usuário ("eu como admin quero ter
 * acesso ao módulo como TST"), os administradores. Planejador, gestor e consulta só consultam. Usada pelas
 * rotas, e pela tela só para esconder botões. */
export const canWriteSafety = (profile: { tst?: boolean; role?: string } | null | undefined): boolean =>
  profile?.tst === true || profile?.role === 'admin';

/** Finaliza apontamento quem grava na aba (TST, admin) e, desde 15/11/2026, quem recebeu do admin a liberação
 * "Concluir apontamentos" (`SAFETY_RESOLVE_PERMISSION` em `modules`): há obra sem TST o tempo todo. */
export const canResolveSafety = (profile: { tst?: boolean; role?: string; modules?: readonly string[] } | null | undefined): boolean =>
  canWriteSafety(profile) || (Array.isArray(profile?.modules) && profile.modules.includes(SAFETY_RESOLVE_PERMISSION));

/** O que cabe a quem tem só a liberação de concluir: a foto da correção e a finalização, em apontamento em
 * aberto. Lança a recusa pronta para o usuário; apontamento que não existe fica para o planejador recusar.
 * Pura: a rota e o modo de campo (sem sinal) usam a mesma conferência. */
export function assertResolveOnlyCommand(data: Pick<SafetyData, 'items'>, command: SafetyCommand): void {
  const allowed = command.type === 'resolve_item' || (command.type === 'add_photo' && command.kind === 'correction');
  if (!allowed) fail(SAFETY_RESOLVE_ONLY_MESSAGE);
  const item = data.items.find(i => i.id === (command as { itemId?: unknown }).itemId);
  if (item && item.status !== 'open' && command.type === 'add_photo') fail(SAFETY_RESOLVE_ONLY_MESSAGE);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_IMAGE_SIDE = 20_000;

const fail = (message: string): never => {
  throw new Error(message);
};
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
/** Id opcional: o navegador pode mandar `null` ou texto vazio para "sem tipo". */
const optionalId = (value: unknown) => {
  if (value === undefined || value === null || value === '') return undefined;
  return typeof value === 'string' ? value : fail('Identificador inválido.');
};
const requiredId = (value: unknown, message: string) => (typeof value === 'string' && value ? value : fail(message));

/** "Sinalização", "sinalizacao" e " SINALIZAÇÃO " são o mesmo nome: a comparação ignora acento, caixa e
 * espaços repetidos (a pontuação conta: "EPI's" e "EPIs" são nomes diferentes). */
export const normalizeSafetyName = (name: string) => name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

function validTypeName(value: unknown) {
  const name = text(value).replace(/\s+/g, ' ');
  if (!name) fail('Informe o nome do tipo.');
  if (name.length > SAFETY_LIMITS.maxName) fail(`O nome do tipo passa de ${SAFETY_LIMITS.maxName} caracteres.`);
  return name;
}

function rejectDuplicate(name: string, existing: { id: string; name: string }[], message: string, selfId?: string) {
  const key = normalizeSafetyName(name);
  if (existing.some(e => e.id !== selfId && normalizeSafetyName(e.name) === key)) fail(message);
}

const nextOrder = (rows: { orderIndex: number }[]) => rows.reduce((max, r) => Math.max(max, r.orderIndex), -1) + 1;

function validDate(value: unknown, label: string) {
  const date = typeof value === 'string' ? value : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) fail(`${label} inválida.`);
  return date;
}

function optionalCount(value: unknown, label: string, max: number) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) return fail(`${label} da foto inválido.`);
  if (value > max) return fail(label === 'Tamanho' ? 'A foto passa do tamanho máximo permitido.' : `${label} da foto inválido.`);
  return value;
}

function validConsequence(value: unknown): SafetyConsequence {
  if (value === undefined || value === null || value === '') return fail('Informe a consequência do risco.');
  return isSafetyConsequence(value) ? value : fail('Consequência do risco inválida.');
}

function validProbability(value: unknown): SafetyProbability {
  if (value === undefined || value === null || value === '') return fail('Informe a probabilidade do risco.');
  return isSafetyProbability(value) ? value : fail('Probabilidade do risco inválida.');
}

/** "Local" é texto livre e opcional: o histórico da planilha tem linhas sem local, então vazio vale. */
function validLocation(value: unknown) {
  if (value !== undefined && value !== null && typeof value !== 'string') fail('Local inválido.');
  const location = text(value).replace(/\s+/g, ' ');
  if (location.length > SAFETY_LIMITS.maxLocation) fail(`O local passa de ${SAFETY_LIMITS.maxLocation} caracteres.`);
  return location;
}

const emptyRows = (): SafetyRowSet => ({ types: [], items: [], photos: [] });
const emptyDeletes = (): Record<SafetyTable, string[]> => ({ types: [], items: [], photos: [] });

function mutation(workId: string | undefined, parts: Partial<Omit<SafetyMutation, 'workId'>> = {}): SafetyMutation {
  return { ...(workId ? { workId } : {}), insert: emptyRows(), update: emptyRows(), delete: emptyDeletes(), removeFiles: [], ...parts };
}
const rows = (partial: Partial<SafetyRowSet>): SafetyRowSet => ({ ...emptyRows(), ...partial });
const deletes = (partial: Partial<Record<SafetyTable, string[]>>) => ({ ...emptyDeletes(), ...partial });

function find<T extends { id: string }>(list: T[], id: unknown, message: string): T {
  return list.find(r => r.id === id) ?? fail(message);
}

/** A obra (ou o registro) que o comando altera; a rota confere o acesso antes de carregar os dados. */
export function safetyCommandTarget(command: SafetyCommand): SafetyTarget {
  switch (command.type) {
    case 'create_type':
    case 'reorder_types':
      return { global: true };
    case 'update_type':
      requiredId(command.typeId, 'Tipo de apontamento não informado.');
      return { global: true };
    case 'create_item':
    case 'update_items':
      return { workId: requiredId(command.workId, 'Obra não informada.') };
    case 'update_item':
    case 'add_photo':
    case 'resolve_item':
    case 'reopen_item':
    case 'delete_item':
      return { table: 'items', id: requiredId(command.itemId, 'Apontamento não informado.') };
    case 'delete_photo':
      return { table: 'photos', id: requiredId(command.photoId, 'Foto não informada.') };
    default:
      return fail('Comando desconhecido.');
  }
}

/** Confere só o formato mínimo do corpo (objeto com tipo conhecido); o resto o planejador valida. */
export function parseSafetyCommand(body: unknown): SafetyCommand {
  const type = (body as { type?: unknown } | null)?.type;
  if (!body || typeof body !== 'object' || Array.isArray(body) || typeof type !== 'string') return fail('Comando inválido.');
  if (!(SAFETY_COMMAND_TYPES as readonly string[]).includes(type)) return fail('Comando desconhecido.');
  return body as SafetyCommand;
}

type ItemFields = Pick<SafetyItem, 'typeId' | 'consequence' | 'probability' | 'description' | 'location' | 'observedOn'>;

/** Campos comuns a criar e editar apontamento. Em edição, um tipo já desativado pode continuar no
 * apontamento (o histórico não muda), mas não ser escolhido de novo. */
function itemFields(
  data: SafetyData,
  input: Extract<SafetyCommand, { type: 'create_item' | 'update_item' }>,
  today: string,
  current?: SafetyItem,
): ItemFields {
  const typeId = optionalId(input.typeId);
  if (typeId) {
    const type = find(data.types, typeId, 'Tipo de apontamento não encontrado.');
    if (!type.active && current?.typeId !== typeId) fail(`O tipo "${type.name}" está desativado.`);
  }
  const consequence = validConsequence(input.consequence);
  const probability = validProbability(input.probability);
  const description = text(input.description);
  if (!description) fail('Descreva o apontamento.');
  if (description.length > SAFETY_LIMITS.maxDescription) fail(`A descrição passa de ${SAFETY_LIMITS.maxDescription} caracteres.`);
  const location = validLocation(input.location);
  const observedOn = validDate(input.observedOn, 'Data do apontamento');
  if (observedOn > today) fail('A data do apontamento não pode estar no futuro.');
  return { typeId, consequence, probability, description, location, observedOn };
}

/** O pedido de finalizar é o que já está gravado: mesma pessoa, mesma data da correção e mesmo "como foi
 * corrigido" (o texto compara aparado, como é gravado). Só então a repetição deixa de ser recusa. */
function sameResolution(item: SafetyItem, command: Extract<SafetyCommand, { type: 'resolve_item' }>, actorId: string) {
  const note = command.resolutionNote;
  if (note !== undefined && note !== null && typeof note !== 'string') return false;
  return (
    item.status === 'resolved' &&
    item.resolvedBy === actorId &&
    typeof command.correctedOn === 'string' &&
    item.correctedOn === command.correctedOn &&
    (item.resolutionNote ?? '') === text(note)
  );
}

/** O pedido de reabrir é a última reabertura gravada: mesma pessoa e mesma justificativa (comparada como é
 * gravada), com o apontamento ainda aberto. Sem a migração 0073 o apontamento não guarda quem reabriu, e a
 * repetição continua recusada. */
function sameReopen(item: SafetyItem, command: Extract<SafetyCommand, { type: 'reopen_item' }>, actorId: string) {
  if (typeof command.reason !== 'string') return false;
  const reason = text(command.reason).replace(/\r\n?/g, '\n');
  return item.status === 'open' && !!reason && item.reopenedBy === actorId && item.reopenReason === reason;
}

/** Planeja a gravação de um comando sobre os tipos e os apontamentos da obra a que ele se refere. */
export function planSafetyCommand(data: SafetyData, command: SafetyCommand, ctx: SafetyContext): SafetyMutation {
  const { now, actorId } = ctx;
  const today = ctx.today ?? now.slice(0, 10);
  const stamp = { createdAt: now, updatedAt: now };

  switch (command.type) {
    case 'create_type': {
      const name = validTypeName(command.name);
      // Inclui os desativados: o banco tem nome único, e reativar é o caminho para reusar.
      rejectDuplicate(name, data.types, `Já existe o tipo "${name}". Se estiver desativado, reative-o.`);
      const type: SafetyType = { id: ctx.newId(), name, orderIndex: nextOrder(data.types), active: true, ...stamp };
      return mutation(undefined, { insert: rows({ types: [type] }) });
    }
    case 'update_type': {
      const type = find(data.types, command.typeId, 'Tipo de apontamento não encontrado.');
      const next = { ...type, updatedAt: now };
      if (command.name !== undefined) {
        next.name = validTypeName(command.name);
        rejectDuplicate(next.name, data.types, `Já existe o tipo "${next.name}". Se estiver desativado, reative-o.`, type.id);
      }
      if (command.active !== undefined) {
        if (typeof command.active !== 'boolean') fail('Situação do tipo inválida.');
        next.active = command.active;
      }
      return mutation(undefined, { update: rows({ types: [next] }) });
    }
    case 'reorder_types': {
      const ids = Array.isArray(command.typeIds) ? command.typeIds : [];
      // A nova ordem tem de citar cada tipo uma vez: outro TST pode ter criado um no meio tempo.
      const exact =
        ids.length === data.types.length && new Set(ids).size === ids.length && ids.every(id => data.types.some(t => t.id === id));
      if (!exact) fail('A lista de tipos mudou. Recarregue a página e reordene de novo.');
      const types = ids
        .map((id, orderIndex) => ({ type: data.types.find(t => t.id === id)!, orderIndex }))
        .filter(({ type, orderIndex }) => type.orderIndex !== orderIndex)
        .map(({ type, orderIndex }) => ({ ...type, orderIndex, updatedAt: now }));
      return mutation(undefined, { update: rows({ types }) });
    }
    case 'create_item': {
      const workId = requiredId(command.workId, 'Obra não informada.');
      // O id vem do navegador para a foto subir logo em seguida; tem de ser UUID e inédito.
      if (typeof command.itemId !== 'string' || !UUID.test(command.itemId)) fail('Identificador do apontamento inválido.');
      if (data.items.some(i => i.id === command.itemId)) fail('Este apontamento já foi registrado.');
      const fields = itemFields(data, command, today);
      const item: SafetyItem = {
        id: command.itemId,
        workId,
        ...fields,
        status: 'open',
        origin: ctx.importing ? 'planilha' : 'app',
        createdBy: actorId,
        ...stamp,
      };
      return mutation(workId, { insert: rows({ items: [item] }) });
    }
    case 'update_item': {
      const item = find(data.items, command.itemId, 'Apontamento não encontrado.');
      const fields = itemFields(data, command, today, item);
      if (item.correctedOn && fields.observedOn > item.correctedOn)
        fail('A data do apontamento não pode ser posterior à data da correção.');
      // Status, origem e autor não mudam na edição: só os campos da planilha.
      return mutation(item.workId, { update: rows({ items: [{ ...item, ...fields, updatedAt: now }] }) });
    }
    case 'update_items': {
      const workId = requiredId(command.workId, 'Obra não informada.');
      if (!Array.isArray(command.itemIds) || !command.itemIds.length) fail('Escolha ao menos um apontamento.');
      if (command.itemIds.length > SAFETY_LIMITS.maxBulkItems) fail(`Edite até ${SAFETY_LIMITS.maxBulkItems} apontamentos de cada vez.`);
      const ids = [...new Set(command.itemIds)];
      const items = ids.map(id =>
        find(data.items, typeof id === 'string' ? id : '', 'Um dos apontamentos não foi encontrado. Recarregue a página.'),
      );
      if (items.some(item => item.workId !== workId)) fail('Os apontamentos precisam ser desta obra.');
      const change: Partial<Pick<SafetyItem, 'typeId' | 'consequence' | 'probability' | 'location'>> = {};
      // Na edição em lote não se escolhe tipo desativado: a lista da tela só mostra os ativos.
      if (command.typeId !== undefined) {
        if (command.typeId === null || command.typeId === '') change.typeId = undefined;
        else {
          const type = find(data.types, command.typeId, 'Tipo de apontamento não encontrado.');
          if (!type.active) fail(`O tipo "${type.name}" está desativado.`);
          change.typeId = type.id;
        }
      }
      if (command.consequence !== undefined) change.consequence = validConsequence(command.consequence);
      if (command.probability !== undefined) change.probability = validProbability(command.probability);
      if (command.location !== undefined) change.location = validLocation(command.location);
      if (!Object.keys(change).length) fail('Escolha o que mudar: tipo, consequência, probabilidade ou local.');
      return mutation(workId, { update: rows({ items: items.map(item => ({ ...item, ...change, updatedAt: now })) }) });
    }
    case 'add_photo': {
      const item = find(data.items, command.itemId, 'Apontamento não encontrado.');
      if (typeof command.photoId !== 'string' || !UUID.test(command.photoId)) fail('Identificador da foto inválido.');
      if (data.photos.some(p => p.id === command.photoId)) fail('Esta foto já foi registrada.');
      if (command.kind !== 'issue' && command.kind !== 'correction') fail('Tipo de foto inválido.');
      // Só aceita os caminhos que a rota de envio liberou: impede apontar para arquivo de outra obra.
      const paths = safetyPhotoPaths(item.workId, item.id, command.photoId);
      if (command.storagePath !== paths.storagePath || command.thumbPath !== paths.thumbPath) fail('Caminho da foto inválido.');
      if (data.photos.filter(p => p.itemId === item.id).length >= SAFETY_LIMITS.maxPhotosPerItem)
        fail(`O apontamento já tem ${SAFETY_LIMITS.maxPhotosPerItem} fotos, o máximo permitido.`);
      const photo: SafetyPhoto = {
        id: command.photoId,
        itemId: item.id,
        workId: item.workId,
        kind: command.kind,
        ...paths,
        width: optionalCount(command.width, 'Largura', MAX_IMAGE_SIDE),
        height: optionalCount(command.height, 'Altura', MAX_IMAGE_SIDE),
        bytes: optionalCount(command.bytes, 'Tamanho', SAFETY_LIMITS.maxPhotoBytes),
        createdBy: actorId,
        createdAt: now,
      };
      return mutation(item.workId, { insert: rows({ photos: [photo] }) });
    }
    case 'delete_photo': {
      const photo = find(data.photos, command.photoId, 'Foto não encontrada.');
      const item = data.items.find(i => i.id === photo.itemId);
      if (item?.status === 'resolved' && photo.kind === 'correction') {
        const corrections = data.photos.filter(p => p.itemId === item.id && p.kind === 'correction');
        if (corrections.length <= 1) fail('Reabra o apontamento antes de apagar a última foto da correção.');
      }
      return mutation(photo.workId, { delete: deletes({ photos: [photo.id] }), removeFiles: [photo.storagePath, photo.thumbPath] });
    }
    case 'resolve_item': {
      const item = find(data.items, command.itemId, 'Apontamento não encontrado.');
      if (item.status !== 'open') {
        // Repetição do MESMO pedido (mesma pessoa, mesma data, mesmo texto): o campo reenvia quando a resposta da
        // primeira tentativa se perdeu. O estado pedido já é o gravado, então nada é regravado (a data, a hora e
        // quem finalizou ficam os da primeira vez) e a resposta é de sucesso, que a fila conta como enviada.
        // Finalizado por outra pessoa, ou com outra data ou outro texto, continua recusado.
        if (sameResolution(item, command, actorId)) return mutation(item.workId);
        fail('O apontamento já está finalizado.');
      }
      const correctedOn = validDate(command.correctedOn, 'Data da correção');
      if (correctedOn < item.observedOn) fail('A data da correção não pode ser anterior à data do apontamento.');
      if (correctedOn > today) fail('A data da correção não pode estar no futuro.');
      // A importação da planilha traz apontamentos já corrigidos sem a foto no sistema; só ela dispensa a foto.
      if (!ctx.importing && !data.photos.some(p => p.itemId === item.id && p.kind === 'correction'))
        fail('Envie a foto da correção para finalizar o apontamento.');
      if (command.resolutionNote !== undefined && command.resolutionNote !== null && typeof command.resolutionNote !== 'string')
        fail('Descrição da correção inválida.');
      const note = text(command.resolutionNote);
      if (note.length > SAFETY_LIMITS.maxResolutionNote)
        fail(`A descrição da correção passa de ${SAFETY_LIMITS.maxResolutionNote} caracteres.`);
      const resolved: SafetyItem = {
        ...item,
        status: 'resolved',
        correctedOn,
        resolvedAt: now,
        resolvedBy: actorId,
        updatedAt: now,
        ...(note ? { resolutionNote: note } : {}),
      };
      return mutation(item.workId, { update: rows({ items: [resolved] }) });
    }
    case 'reopen_item': {
      const item = find(data.items, command.itemId, 'Apontamento não encontrado.');
      if (item.status !== 'resolved') {
        // Repetição do MESMO pedido: o apontamento está aberto porque esta pessoa o reabriu por último, com esta
        // justificativa. Nada é regravado, então o contador não sobe e a rota não manda o e-mail de novo (ela só
        // avisa quando há apontamento atualizado). Aberto por outro motivo, ou reaberto por outra pessoa ou com
        // outra justificativa, continua recusado.
        if (sameReopen(item, command, actorId)) return mutation(item.workId);
        fail('O apontamento já está aberto.');
      }
      // Justificativa obrigatória (09/12/2026, pedido da equipe de SST): fica no apontamento e vai no e-mail aos
      // TSTs da obra (a rota envia depois de gravar).
      if (command.reason !== undefined && command.reason !== null && typeof command.reason !== 'string')
        fail('Justificativa da reabertura inválida.');
      const reason = text(command.reason).replace(/\r\n?/g, '\n');
      if (!reason) fail('Escreva a justificativa da reabertura.');
      if (reason.length > SAFETY_LIMITS.maxReopenReason)
        fail(`A justificativa da reabertura passa de ${SAFETY_LIMITS.maxReopenReason} caracteres.`);
      // A data, quem finalizou e "como foi corrigido" saem com a finalização; as fotos ficam. Aqui a
      // coluna `resolution_note` nasceu com a tabela (0040), então o repositório sempre grava o nulo e
      // a chave pode sair de vez (na aba 5 ela fica vazia por causa da migração 0034, posterior).
      const reopened: SafetyItem = {
        ...item,
        status: 'open',
        reopenCount: (item.reopenCount ?? 0) + 1,
        reopenedAt: now,
        reopenedBy: actorId,
        reopenReason: reason,
        updatedAt: now,
      };
      delete reopened.correctedOn;
      delete reopened.resolvedAt;
      delete reopened.resolvedBy;
      delete reopened.resolutionNote;
      return mutation(item.workId, { update: rows({ items: [reopened] }) });
    }
    case 'delete_item': {
      const item = find(data.items, command.itemId, 'Apontamento não encontrado.');
      const photos = data.photos.filter(p => p.itemId === item.id);
      return mutation(item.workId, {
        // As linhas das fotos saem pelo cascade, no mesmo comando que apaga o apontamento; os arquivos, o repositório remove depois.
        delete: deletes({ items: [item.id] }),
        removeFiles: photos.flatMap(p => [p.storagePath, p.thumbPath]),
      });
    }
    default:
      return fail('Comando desconhecido.');
  }
}

// ----- Resposta enxuta (23/12/2026) -----

/** Resposta enxuta de um comando de apontamento ou de foto: em vez da obra inteira, só o estado, depois da
 * gravação, dos apontamentos em que o comando mexeu, com TODAS as fotos deles. Quem recebe troca esses apontamentos
 * (e as fotos deles) no que já tem (`mergeSafetyLean`); o resto da obra fica como estava na tela. */
export interface SafetyLean {
  /** Apontamentos em que o comando mexeu. O que não volta em `items` deixou de existir, com as fotos dele. */
  itemIds: string[];
  items: SafetyItem[];
  /** Todas as fotos dos apontamentos de `items`. */
  photos: SafetyPhoto[];
}

/** A resposta enxuta do comando que a rota acabou de gravar, a partir do que ela leu antes e do que o planejador
 * mandou gravar. `null` = devolver a obra inteira: comando de tipo (a lista é única), repetição que não gravou
 * nada, ou edição em lote grande (ver `leanSnapshot`). */
export function safetyLeanResult(before: SafetyData, mutation: SafetyMutation): SafetyLean | null {
  if (mutation.insert.types.length || mutation.update.types.length || mutation.delete.types.length) return null;
  return leanSnapshot(before, {
    items: { insert: mutation.insert.items, update: mutation.update.items, delete: mutation.delete.items },
    photos: { insert: mutation.insert.photos, delete: mutation.delete.photos },
  });
}

/** A ordem em que a leitura da aba 6 traz apontamentos e fotos (por `id`; ver `ORDER` no repositório). */
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Aplica a resposta enxuta no que a tela já tem. Dá o mesmo que reler a obra, se ninguém mais mexeu nela: os
 * apontamentos tocados e as fotos deles passam a ser os da resposta, na ordem da leitura, e o resto (tipos e os
 * outros apontamentos) fica intocado. */
export function mergeSafetyLean<T extends Pick<SafetyData, 'items' | 'photos'>>(data: T, lean: SafetyLean): T {
  const touched = new Set(lean.itemIds);
  return {
    ...data,
    items: mergeLeanRows(data.items, item => touched.has(item.id), lean.items, byId),
    photos: mergeLeanRows(data.photos, photo => touched.has(photo.itemId), lean.photos, byId),
  };
}
