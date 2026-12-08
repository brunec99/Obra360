import type { SiengeOption } from '@/domain/daily-report';
import { DEFAULT_SIENGE_ACCOUNT, siengeScopedKey, type SiengeAccount } from '@/domain/sienge-account';
import { normalizeSiengeUserCode, normalizeSiengeUsers, type SiengeDailyReportBody, type SiengeUser } from '@/domain/sienge-daily-report';
import { SiengeError, siengeRequest } from './client';
import { enviarConsumo, novoContador, type ContadorSienge } from './consumo';

/** Diário de Obra no Sienge (24/11/2026): as chamadas da API `construction-daily-report`. Importado apenas
 * por Route Handlers. As leituras de apoio (tipos e locais) ficam 10 minutos na memória do processo, para
 * abrir o diário não gastar a cota de 200 requisições por minuto; as gravações passam por `siengeRequest`
 * com `POST`/`DELETE`, que nunca repete a chamada sozinho.
 *
 * Desde 05/12/2026 toda função recebe a CONTA do Sienge (`atr` ou `dreamis`, a do Tauá; padrão `atr`): ela
 * escolhe a credencial e o ritmo das chamadas (`novoContador`) e entra na chave de toda memória, porque os
 * mesmos números (empreendimento 1, tipo 3) existem nas duas bases com significados diferentes. */

const BASE = '/construction-daily-report';
const PAGE = 200;
/** Trava contra uma rota que ignore o `offset`. */
const MAX_PAGES = 25;
const CACHE_MS = 10 * 60 * 1000;
const FILE_NAME_MAX = 100;
/** A foto tem até 2 MB; o envio do anexo ganha mais tempo que uma consulta. */
const UPLOAD_TIMEOUT_MS = 60_000;

export interface SiengeDailyTypes {
  eventTypes: SiengeOption[];
  crewTypes: SiengeOption[];
  equipmentTypes: SiengeOption[];
}

/* ---------- cache em memória ---------- */

const cache = new Map<string, { until: number; value: unknown }>();
function cached<T>(key: string): { value: T } | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (hit.until <= Date.now()) {
    cache.delete(key);
    return null;
  }
  return { value: hit.value as T };
}
const remember = <T>(key: string, value: T): T => {
  cache.set(key, { until: Date.now() + CACHE_MS, value });
  return value;
};
/** Esvazia o cache de tipos, locais, usuários e insumos (testes; e depois de ligar a obra a outro empreendimento). */
export function clearDailyReportCache() {
  cache.clear();
  usersLoadedAt.clear();
  resourcesPending.clear();
}

/* ---------- leituras ---------- */

/** Uma chamada com contagem de consumo própria, enviada ao fim mesmo quando falha. */
async function counted<T>(account: SiengeAccount, run: (contador: ContadorSienge) => Promise<T>): Promise<T> {
  const contador = novoContador('diario', account);
  try {
    return await run(contador);
  } finally {
    await enviarConsumo(contador);
  }
}

/** Percorre as páginas (`results` + `limit`/`offset`), com o texto do Sienge nas recusas. */
async function collect(contador: ContadorSienge, path: string, query: Record<string, string | number> = {}): Promise<unknown[]> {
  const all: unknown[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { body } = await siengeRequest(contador, path, { query: { ...query, limit: PAGE, offset: page * PAGE }, detail: true });
    const results = Array.isArray((body as { results?: unknown } | null)?.results) ? (body as { results: unknown[] }).results : [];
    all.push(...results);
    if (results.length < PAGE) break;
  }
  return all;
}

const positiveInt = (value: unknown): number | null => {
  const n = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : null;
};
function option(raw: unknown): SiengeOption | null {
  if (!raw || typeof raw !== 'object') return null;
  const { id, description } = raw as { id?: unknown; description?: unknown };
  const code = positiveInt(id);
  const label = typeof description === 'string' ? description.trim() : '';
  return code !== null && label ? { id: code, label } : null;
}
const byLabel = (a: SiengeOption, b: SiengeOption) => a.label.localeCompare(b.label, 'pt-BR') || a.id - b.id;

/** Separa os tipos do Sienge (`type`: `Event`, `Crew`, `Equipment`) e deixa de fora os inativos. Puro. */
export function normalizeDailyTypes(results: readonly unknown[]): SiengeDailyTypes {
  const types: SiengeDailyTypes = { eventTypes: [], crewTypes: [], equipmentTypes: [] };
  const seen = new Set<string>();
  for (const raw of results) {
    const item = option(raw);
    if (!item) continue;
    const { isActive, type } = raw as { isActive?: unknown; type?: unknown };
    if (isActive === false) continue;
    const kind = typeof type === 'string' ? type.trim().toLowerCase() : '';
    const list =
      kind === 'event' ? types.eventTypes : kind === 'crew' ? types.crewTypes : kind === 'equipment' ? types.equipmentTypes : null;
    if (!list || seen.has(`${kind}:${item.id}`)) continue;
    seen.add(`${kind}:${item.id}`);
    list.push(item);
  }
  types.eventTypes.sort(byLabel);
  types.crewTypes.sort(byLabel);
  types.equipmentTypes.sort(byLabel);
  return types;
}

/** Tipos de ocorrência, de equipe e de equipamento cadastrados no Sienge (só os ativos). Na Dreamis vêm só os
 * de ocorrência: equipe e equipamento vão por insumo (`listDailyResources`). */
export async function listDailyReportTypes(account: SiengeAccount = DEFAULT_SIENGE_ACCOUNT): Promise<SiengeDailyTypes> {
  const key = siengeScopedKey(account, 'types');
  const hit = cached<SiengeDailyTypes>(key);
  if (hit) return hit.value;
  return remember(key, normalizeDailyTypes(await counted(account, contador => collect(contador, `${BASE}/types`))));
}

/** Locais do empreendimento no Sienge. Devolve `null` quando o usuário de API não tem a consulta liberada
 * (403; foi o caso até a liberação de 24/11/2026): o diário segue sem a lista e o local é ligado digitando o
 * código. */
export async function listSites(buildingId: number, account: SiengeAccount = DEFAULT_SIENGE_ACCOUNT): Promise<SiengeOption[] | null> {
  const key = siengeScopedKey(account, `sites:${buildingId}`);
  const hit = cached<SiengeOption[] | null>(key);
  if (hit) return hit.value;
  try {
    const results = await counted(account, contador => collect(contador, '/sites', { buildingId }));
    const sites = results.map(option).filter((item): item is SiengeOption => item !== null);
    return remember(key, sites.sort(byLabel));
  } catch (error) {
    // O 403 também fica no cache: perguntar de novo a cada abertura do diário só gastaria a cota.
    if (error instanceof SiengeError && error.upstream === 403) return remember(key, null);
    throw error;
  }
}

/* ---------- insumos do diário (modo `resource`, Dreamis) ---------- */

/** Insumos do orçamento que o diário da Dreamis aceita como mão de obra e como equipamento. */
export interface SiengeDailyResources {
  crewTypes: SiengeOption[];
  equipmentTypes: SiengeOption[];
}

/** Trava contra uma rota que ignore o `offset`: 50 páginas são 10 mil insumos (o Tauá tinha 3.526 em 05/12/2026). */
const RESOURCE_MAX_PAGES = 50;
/** O orçamento do Tauá são 18 páginas: a lista vale 3 horas. Insumo novo no orçamento aparece na leitura seguinte. */
const RESOURCES_MS = 3 * 60 * 60 * 1000;
/** Os diários mais recentes lidos para achar os insumos que a equipe já usa. */
const RECENT_REPORTS = 8;
const RECENT_DAYS = 45;

type UsedResource = { id: number; label: string };

/** Os insumos do diário, a partir do orçamento e dos diários recentes da obra. Puro.
 *
 * O orçamento diz a categoria de cada insumo (`LABOR`, `EQUIPMENT`, `MATERIAL`, `OTHER`), mas a equipe do
 * Tauá também lança no diário insumos de outras categorias: nos 127 diários feitos à mão até 05/12/2026,
 * "Operador de maquinário" e "Laboratorista" (OTHER) foram como mão de obra, e "Perfuratriz para tirante"
 * (MATERIAL) como equipamento. Por isso cada lista é: os insumos usados nos diários recentes (os mais usados
 * primeiro), e depois os da categoria (`LABOR` ou `EQUIPMENT`) em ordem alfabética. Nome repetido na lista
 * ("Ajudante" por hora, 38, e por dia, 5551) leva o código junto, para o administrador escolher: aí a função
 * não casa sozinha pelo nome e precisa da ligação. */
export function normalizeDailyResources(budget: readonly unknown[], recent: readonly unknown[]): SiengeDailyResources {
  const byId = new Map<number, { label: string; category: string }>();
  for (const raw of budget) {
    if (!raw || typeof raw !== 'object') continue;
    const { id, description, category } = raw as { id?: unknown; description?: unknown; category?: unknown };
    const code = positiveInt(id);
    const label = typeof description === 'string' ? description.replace(/\s+/g, ' ').trim() : '';
    if (code === null || !label || byId.has(code)) continue;
    byId.set(code, { label, category: typeof category === 'string' ? category.trim().toUpperCase() : '' });
  }
  const usage = (field: 'crews' | 'equipments') => {
    const count = new Map<number, UsedResource & { times: number }>();
    for (const report of recent) {
      const lines = (report as Record<string, unknown> | null)?.[field];
      if (!Array.isArray(lines)) continue;
      for (const line of lines) {
        const { resourceId, description } = (line ?? {}) as { resourceId?: unknown; description?: unknown };
        const code = positiveInt(resourceId);
        if (code === null) continue;
        const label = byId.get(code)?.label ?? (typeof description === 'string' ? description.replace(/\s+/g, ' ').trim() : '');
        if (!label) continue;
        const current = count.get(code);
        if (current) current.times++;
        else count.set(code, { id: code, label, times: 1 });
      }
    }
    return [...count.values()].sort((a, b) => b.times - a.times || a.label.localeCompare(b.label, 'pt-BR') || a.id - b.id);
  };
  const list = (field: 'crews' | 'equipments', category: string, strict: boolean): SiengeOption[] => {
    // `strict`: só insumos da categoria, mesmo entre os usados nos diários recentes. A tela do Sienge aceita qualquer
    // insumo na mão de obra, mas a API não: "O insumo Operador de maquinário não é do tipo esperado" (5502, categoria
    // OTHER, Tauá, 08/12/2026). Insumo usado que não está no orçamento (categoria desconhecida) também fica de fora.
    const used = usage(field).filter(item => !strict || byId.get(item.id)?.category === category);
    const usedIds = new Set(used.map(item => item.id));
    const rest = [...byId.entries()]
      .filter(([id, item]) => item.category === category && !usedIds.has(id))
      .map(([id, item]) => ({ id, label: item.label }))
      .sort(byLabel);
    const all: SiengeOption[] = [...used.map(({ id, label }) => ({ id, label })), ...rest];
    const key = (label: string) =>
      label
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
    const seen = new Map<string, number>();
    for (const item of all) seen.set(key(item.label), (seen.get(key(item.label)) ?? 0) + 1);
    return all.map(item => ((seen.get(key(item.label)) ?? 0) > 1 ? { id: item.id, label: `${item.label} (cód. ${item.id})` } : item));
  };
  // Equipamento segue como antes (os usados entram mesmo de outra categoria): a equipe do Tauá usa "Perfuratriz para
  // tirante", que é MATERIAL, e a API aceitou insumo fora de EQUIPMENT no diário de teste nº 151 (7088 Perfuratriz).
  return { crewTypes: list('crews', 'LABOR', true), equipmentTypes: list('equipments', 'EQUIPMENT', false) };
}

/** `yyyy-MM-dd` de `days` dias antes de hoje (UTC; a janela é larga, o fuso não muda o resultado). */
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

const resourcesPending = new Map<string, Promise<SiengeDailyResources>>();

/** Os insumos de mão de obra e de equipamento do diário de um empreendimento (modo `resource`): o orçamento
 * inteiro (`GET /building-cost-estimations/{id}/resources`, que não filtra por categoria: 18 páginas no Tauá) e
 * os últimos diários da obra (uma consulta + até 8 leituras). Fica 3 horas na memória, e pedidos ao mesmo tempo
 * dividem uma leitura só. Diário recente que não abrir não impede a lista: ela sai só com as categorias. */
export async function listDailyResources(buildingId: number, account: SiengeAccount): Promise<SiengeDailyResources> {
  const key = siengeScopedKey(account, `resources:${buildingId}`);
  const hit = cached<SiengeDailyResources>(key);
  if (hit) return hit.value;
  let pending = resourcesPending.get(key);
  if (!pending) {
    pending = counted(account, async contador => {
      const budget: unknown[] = [];
      for (let page = 0; page < RESOURCE_MAX_PAGES; page++) {
        const { body } = await siengeRequest(contador, `/building-cost-estimations/${buildingId}/resources`, {
          query: { limit: PAGE, offset: page * PAGE },
          detail: true,
        });
        const read = body as { results?: unknown; resultSetMetadata?: { count?: unknown } } | null;
        const results = Array.isArray(read?.results) ? read.results : [];
        budget.push(...results);
        const count = Number(read?.resultSetMetadata?.count);
        if (results.length < PAGE || (Number.isFinite(count) && budget.length >= count)) break;
      }
      const recent: unknown[] = [];
      try {
        const reports = await collect(contador, BASE, { buildingId, startDate: daysAgo(RECENT_DAYS), endDate: daysAgo(0) });
        const ids = reports
          .map(raw => ({
            id: positiveInt((raw as { id?: unknown } | null)?.id),
            date: String((raw as { date?: unknown } | null)?.date ?? ''),
          }))
          .filter((item): item is { id: number; date: string } => item.id !== null)
          .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
          .slice(0, RECENT_REPORTS);
        for (const { id } of ids) {
          const { body } = await siengeRequest(contador, `${BASE}/${buildingId}/${id}`, { detail: true });
          if (body && typeof body === 'object') recent.push(body);
        }
      } catch (error) {
        if (!(error instanceof SiengeError)) throw error;
      }
      return normalizeDailyResources(budget, recent);
    }).then(
      value => {
        resourcesPending.delete(key);
        cache.set(key, { until: Date.now() + RESOURCES_MS, value });
        return value;
      },
      error => {
        resourcesPending.delete(key);
        throw error;
      },
    );
    resourcesPending.set(key, pending);
  }
  return pending;
}

/** Os usuários do Sienge (`GET /users`; 307 em 27/11/2026, duas páginas). Uma hora na memória do processo:
 * muda pouco. Substitui a leitura dos diários do último ano (até 25 páginas), que só achava quem já tinha
 * assinado diário. Não existe `GET /users/{id}`: o gateway corta o id no ponto (medido no formulário de
 * compras, 05/09/2026), então conferir um login é procurar nesta lista. */
export async function listSiengeUsers(account: SiengeAccount = DEFAULT_SIENGE_ACCOUNT): Promise<SiengeUser[]> {
  const hit = cached<SiengeUser[]>(siengeScopedKey(account, 'users'));
  return hit ? hit.value : reloadSiengeUsers(account);
}

const USERS_MS = 6 * CACHE_MS;
/** Recarga ao vivo no máximo a cada 60 s: "Verificar de novo" clicado por dez pessoas não vira vinte chamadas. */
const USERS_RELOAD_MS = 60_000;
const usersLoadedAt = new Map<SiengeAccount, number>();
async function reloadSiengeUsers(account: SiengeAccount): Promise<SiengeUser[]> {
  usersLoadedAt.set(account, Date.now());
  const users = normalizeSiengeUsers(await counted(account, contador => collect(contador, '/users')));
  cache.set(siengeScopedKey(account, 'users'), { until: Date.now() + USERS_MS, value: users });
  return users;
}

/** O usuário do Sienge com esse login, ou nulo. Não achar na lista guardada é justamente o caso de quem
 * acabou de ganhar acesso: antes de dizer que não existe, relê o Sienge (respeitando a trava de 60 s).
 * `live` (o "Verificar de novo") relê mesmo achando, para pegar quem foi reativado. */
export async function findSiengeUser(
  code: string,
  { live = false, account = DEFAULT_SIENGE_ACCOUNT }: { live?: boolean; account?: SiengeAccount } = {},
): Promise<SiengeUser | null> {
  const id = normalizeSiengeUserCode(code);
  const find = (users: readonly SiengeUser[]) => users.find(user => user.id === id) ?? null;
  const loadedAt = () => usersLoadedAt.get(account) ?? 0;
  const before = loadedAt();
  let user = find(await listSiengeUsers(account));
  const justLoaded = loadedAt() !== before;
  if ((!user || live) && !justLoaded && Date.now() - loadedAt() >= USERS_RELOAD_MS) user = find(await reloadSiengeUsers(account));
  return user;
}

/** O número do diário que o Sienge já tem para o empreendimento na data, ou `null`. */
export async function findDailyReportByDate(
  buildingId: number,
  date: string,
  account: SiengeAccount = DEFAULT_SIENGE_ACCOUNT,
): Promise<number | null> {
  const results = await counted(account, contador => collect(contador, BASE, { buildingId, startDate: date, endDate: date }));
  for (const raw of results) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as { id?: unknown; date?: unknown; buildingId?: unknown };
    // Confere a data e a obra quando o Sienge as devolve: um filtro ignorado não pode virar "já existe".
    if (typeof item.date === 'string' && item.date.slice(0, 10) !== date) continue;
    if (item.buildingId !== undefined && item.buildingId !== null && positiveInt(item.buildingId) !== buildingId) continue;
    const id = positiveInt(item.id);
    if (id !== null) return id;
  }
  return null;
}

/* ---------- gravações (uma tentativa só) ---------- */

/** O número no fim do `Location` (`…/construction-daily-report/32/123`). */
const idFromLocation = (location: string | null) => positiveInt(location?.match(/\/(\d+)\/?(?:\?.*)?$/)?.[1]);

/** Cria o diário no Sienge e devolve o número dele. Se o Sienge aceitar (201) sem dizer o número, procura
 * pelo diário da data (leitura, pode repetir); sem achar, lança — quem chama registra o caso. */
export async function createDailyReport(body: SiengeDailyReportBody, account: SiengeAccount = DEFAULT_SIENGE_ACCOUNT): Promise<number> {
  const response = await counted(account, contador => siengeRequest(contador, BASE, { method: 'POST', json: body }));
  const id = positiveInt((response.body as { id?: unknown } | null)?.id) ?? idFromLocation(response.location);
  if (id !== null) return id;
  const found = await findDailyReportByDate(body.buildingId, body.date, account).catch(() => null);
  if (found !== null) return found;
  throw new SiengeError(
    'O Sienge criou o diário, mas não informou o número dele. Confira no Sienge antes de enviar de novo.',
    502,
    response.status,
  );
}

/** Exclui o diário do Sienge (204). O Sienge recusa o que já foi usado em integração; a mensagem dele sobe. */
export async function deleteDailyReport(buildingId: number, id: number, account: SiengeAccount = DEFAULT_SIENGE_ACCOUNT): Promise<void> {
  await counted(account, contador => siengeRequest(contador, `${BASE}/${buildingId}/${id}`, { method: 'DELETE' }));
}

/** Nome de arquivo que o Sienge aceita: até 100 caracteres, sem barra, terminando em `.jpg`. Puro. */
export function attachmentFileName(name: string): string {
  // Sem acento: o Sienge lê o nome da parte do multipart como Latin-1 e grava "ã" como "Ã£".
  const clean = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, '')
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  const stem = clean.replace(/\.jpe?g$/i, '') || 'foto';
  return `${stem.slice(0, FILE_NAME_MAX - 4)}.jpg`;
}

/** Bloco EXIF mínimo (APP1 com um IFD vazio), 24 bytes: `FF E1`, tamanho 22, "Exif\0\0", cabeçalho TIFF
 * big-endian e zero entradas. */
const EXIF_APP1 = Buffer.from([
  0xff, 0xe1, 0x00, 0x16, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00,
]);

/** O Sienge reconhece o JPEG pelos primeiros bytes e só aceita com local, ou no Relatório Fotográfico, o
 * que começa com o bloco EXIF (`FF D8 FF E1`, o das fotos de câmera). Confirmado com gravações reais no
 * Atmos em 24/11/2026: o JPEG que começa direto pela tabela de quantização (`FF D8 FF DB`, o que a
 * compressão gera) volta 422 ("Só é possível marcar para mostrar em relatório os tipos de arquivo: jpeg,
 * jpg e png" e "Somente arquivos do tipo imagem podem ser salvos em um Local"), com qualquer nome e
 * qualquer tipo declarado; o mesmo arquivo com EXIF passa. Por isso, sem recomprimir: insere o bloco EXIF
 * mínimo logo depois do início do arquivo. Leitores de imagem aceitam o bloco em qualquer ordem entre os
 * segmentos de aplicação. O que não é JPEG, ou já começa com EXIF, segue como está. Puro. */
export function withExifHeader(bytes: Buffer): Buffer {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes;
  if (bytes[2] === 0xff && bytes[3] === 0xe1) return bytes;
  return Buffer.concat([bytes.subarray(0, 2), EXIF_APP1, bytes.subarray(2)]);
}

/** Um valor da consulta do anexo em percentual de Latin-1 (ISO-8859-1). O Sienge decodifica a consulta
 * dessa rota como Latin-1: com o percentual de UTF-8 de sempre, "compressão" virou "compressÃ£o"
 * (confirmado no Atmos em 24/11/2026). Português cabe inteiro no Latin-1 (acentos, cedilha, "º", "ª");
 * travessões e aspas tipográficas viram os simples, e o que mesmo assim não couber sai sem acento ou
 * fica de fora. Puro. */
export function latin1QueryValue(value: string): string {
  const plain = value
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/[\u2018-\u201b]/g, "'")
    .replace(/[\u201c-\u201f]/g, '"')
    .replace(/\u2026/g, '...');
  let out = '';
  for (const char of plain) {
    const code = char.codePointAt(0) ?? 0;
    if (code > 0xff) {
      const base = char.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
      if (base && [...base].every(c => (c.codePointAt(0) ?? 0x100) <= 0x7e)) out += encodeURIComponent(base);
      continue;
    }
    out += /[A-Za-z0-9\-_.~]/.test(char) ? char : `%${code.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  return out;
}

/** Anexa uma foto (JPEG) ao diário: multipart com o campo `file`, e descrição, local e "mostrar nos
 * relatórios" na consulta. O Sienge aceita anexo também depois do envio do diário.
 *
 * O local vai como `locationId`, não `localId` como diz a documentação: o Sienge ignora `localId` em
 * silêncio (a foto entra sem local) e grava o local com `locationId` (confirmado no Atmos em 24/11/2026:
 * `locationId=10` virou "6º Pavimento", o mesmo código de local que as atividades usam em `siteId`). */
export async function uploadDailyAttachment(
  buildingId: number,
  id: number,
  query: { description: string; localId?: number; showInReports?: boolean },
  file: { name: string; bytes: Buffer },
  account: SiengeAccount = DEFAULT_SIENGE_ACCOUNT,
): Promise<void> {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(withExifHeader(file.bytes))], { type: 'image/jpeg' }), attachmentFileName(file.name));
  // A consulta vai pronta no caminho (sem `query`), para o percentual em Latin-1 não ser refeito em UTF-8.
  const params = (
    [
      ['description', query.description],
      ['locationId', query.localId],
      ['showInReports', query.showInReports],
    ] as const
  )
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${latin1QueryValue(String(value))}`)
    .join('&');
  await counted(account, contador =>
    siengeRequest(contador, `${BASE}/${buildingId}/${id}/attachments?${params}`, {
      method: 'POST',
      form,
      timeoutMs: UPLOAD_TIMEOUT_MS,
    }),
  );
}
