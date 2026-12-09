import type { LobCalendar } from '../../../domain/lob-calendar';
import { normalizeLobCalendar } from '../../../domain/lob-calendar';
import type { PendingPackage, PendingServicePackage } from '../../../domain/pending-board';
import {
  byPackageName,
  PURCHASES_MIGRATION_MESSAGE,
  type PurchasePackage,
  type PurchaseWorkInput,
  type ServicePackageLink,
} from '../../../domain/purchases';
import type { LobHistoryRecord } from '../../../application/use-cases/lob-history';
import { logRouteError } from '../../log';
import { getServiceClient } from './client';

/** Leitura e gravação da central de compras (migração 0071, 09/12/2026): o cadastro único de pacotes de compra
 * (`purchase_packages`), as ligações serviço × pacote por obra (`lob_service_packages`), a marca "não precisa de
 * compra" do serviço (`lob_services.no_purchase`) e o que a conta das compras previstas lê da Linha de Balanço.
 * Fora do snapshot do planejamento, como as tabelas da 0038 e da 0043. Sem a 0071, tudo aqui lança
 * `PurchasesUnavailableError`, que as rotas transformam em "indisponível". */

const PAGE = 1000;
/** Ids por filtro `in`: vai na URL, e 100 ids não esbarram no limite dela. */
const IN_CHUNK = 100;

export class PurchasesUnavailableError extends Error {
  constructor(message = PURCHASES_MIGRATION_MESSAGE) {
    super(message);
    this.name = 'PurchasesUnavailableError';
  }
}
/** Nome de pacote repetido, ou ligação gravada duas vezes ao mesmo tempo. */
export class PurchasesConflictError extends Error {
  constructor(message = 'Já existe um pacote com esse nome.') {
    super(message);
    this.name = 'PurchasesConflictError';
  }
}

const missingTable = (code?: string) => code === '42P01' || code === 'PGRST205';
const missingColumn = (code?: string) => code === '42703' || code === 'PGRST204';
type DbError = { code?: string; message: string } | null;
function check(error: DbError, action: string) {
  if (!error) return;
  if (missingTable(error.code) || missingColumn(error.code)) throw new PurchasesUnavailableError();
  if (error.code === '23505') throw new PurchasesConflictError();
  if (error.code === '23503') throw new PurchasesConflictError('O serviço ou o pacote não existe mais. Recarregue a página.');
  throw new Error(`Falha ao ${action}: ${error.message}`);
}

function chunks<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

// ----- Linhas (snake_case, como na migração) e conversões -----

type PackageRow = {
  id: string;
  name: string;
  tag: string;
  lead_time_days: number;
  keywords: string | null;
  active: boolean;
  order_index: number;
  created_by: string;
  created_at: string;
  updated_by: string;
  updated_at: string;
};
type LinkRow = {
  id: string;
  work_id: string;
  service_id: string;
  package_id: string;
  lead_time_days: number | null;
  created_by: string;
  created_at: string;
};

const packageFromRow = (r: PackageRow): PurchasePackage => ({
  id: r.id,
  name: r.name,
  // Valor fora da lista não acontece pelo check da migração; cai em MAT para a leitura nunca falhar.
  tag: r.tag === 'eqp' ? 'eqp' : 'mat',
  leadTimeDays: Number(r.lead_time_days) || 0,
  keywords: r.keywords ?? '',
  active: r.active !== false,
  orderIndex: Number(r.order_index) || 0,
  createdBy: r.created_by,
  createdAt: r.created_at,
  updatedBy: r.updated_by,
  updatedAt: r.updated_at,
});
const packageToRow = (p: PurchasePackage): PackageRow => ({
  id: p.id,
  name: p.name,
  tag: p.tag,
  lead_time_days: p.leadTimeDays,
  keywords: p.keywords,
  active: p.active,
  order_index: p.orderIndex,
  created_by: p.createdBy,
  created_at: p.createdAt,
  updated_by: p.updatedBy,
  updated_at: p.updatedAt,
});
const linkFromRow = (r: LinkRow): ServicePackageLink => ({
  id: r.id,
  workId: r.work_id,
  serviceId: r.service_id,
  packageId: r.package_id,
  ...(r.lead_time_days === null || r.lead_time_days === undefined ? {} : { leadTimeDays: Number(r.lead_time_days) }),
  createdBy: r.created_by,
  createdAt: r.created_at,
});
const linkToRow = (l: ServicePackageLink): LinkRow => ({
  id: l.id,
  work_id: l.workId,
  service_id: l.serviceId,
  package_id: l.packageId,
  lead_time_days: l.leadTimeDays ?? null,
  created_by: l.createdBy,
  created_at: l.createdAt,
});

/** O que o quadro precisa de um pacote (`PendingResponse.packages`). */
export const toPendingPackage = (p: PurchasePackage): PendingPackage => ({
  id: p.id,
  name: p.name,
  tag: p.tag,
  leadTimeDays: p.leadTimeDays,
  active: p.active,
});

// ----- Pacotes de compra (cadastro único) -----

/** Todos os pacotes, ativos e inativos, em ordem de tela. */
export async function listPurchasePackages(): Promise<PurchasePackage[]> {
  const all: PackageRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await getServiceClient()
      .from('purchase_packages')
      .select('*')
      .order('name')
      .order('id')
      .range(from, from + PAGE - 1);
    check(error, 'ler purchase_packages');
    all.push(...((data ?? []) as PackageRow[]));
    if (!data || data.length < PAGE) break;
  }
  return all.map(packageFromRow).sort(byPackageName);
}

export async function insertPurchasePackage(pkg: PurchasePackage): Promise<void> {
  const { error } = await getServiceClient().from('purchase_packages').insert(packageToRow(pkg));
  check(error, 'gravar em purchase_packages');
}

/** Atualiza por id, nunca upsert: um pacote apagado por outra pessoa não pode renascer. */
export async function updatePurchasePackage(pkg: PurchasePackage): Promise<void> {
  const row: Partial<PackageRow> = packageToRow(pkg);
  delete row.id;
  delete row.created_by;
  delete row.created_at;
  const { data, error } = await getServiceClient().from('purchase_packages').update(row).eq('id', pkg.id).select('id');
  check(error, 'atualizar purchase_packages');
  if (!data?.length) throw new PurchasesConflictError('Pacote não encontrado. Recarregue a página.');
}

// ----- Ligações serviço × pacote (por obra) -----

export async function listServicePackages(workId: string): Promise<ServicePackageLink[]> {
  return listServicePackagesForWorks([workId]);
}

/** As ligações de várias obras numa leitura só (por lotes de obras), para a aba Compras e para a sugestão
 * "igual em outra obra". */
export async function listServicePackagesForWorks(workIds: readonly string[]): Promise<ServicePackageLink[]> {
  const all: LinkRow[] = [];
  for (const batch of chunks(workIds, IN_CHUNK)) {
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await getServiceClient()
        .from('lob_service_packages')
        .select('*')
        .in('work_id', batch)
        .order('created_at')
        .order('id')
        .range(from, from + PAGE - 1);
      check(error, 'ler lob_service_packages');
      all.push(...((data ?? []) as LinkRow[]));
      if (!data || data.length < PAGE) break;
    }
  }
  return all.map(linkFromRow);
}

/** Nomes dos serviços da Linha de Balanço de várias obras, para a sugestão por nome igual em outra obra. Sem a
 * 0038, vazio. */
export async function listServiceNamesForWorks(workIds: readonly string[]): Promise<{ id: string; workId: string; name: string }[]> {
  const all: { id: string; work_id: string; name: string }[] = [];
  for (const batch of chunks(workIds, IN_CHUNK)) {
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await getServiceClient()
        .from('lob_services')
        .select('id, work_id, name')
        .in('work_id', batch)
        .order('id')
        .range(from, from + PAGE - 1);
      if (error) {
        if (missingTable(error.code)) return [];
        throw new Error(`Falha ao ler lob_services: ${error.message}`);
      }
      all.push(...((data ?? []) as { id: string; work_id: string; name: string }[]));
      if (!data || data.length < PAGE) break;
    }
  }
  return all.map(r => ({ id: r.id, workId: r.work_id, name: r.name }));
}

/** Grava os pacotes de UM serviço: apaga as ligações que saíram, insere as novas, atualiza o lead time das que
 * mudaram e a marca "não precisa de compra". Sem transação no PostgREST: a ordem (apagar, inserir, atualizar)
 * mantém o banco coerente, e a gravação sempre vai presa à obra. Devolve as ligações como ficaram. */
export async function replaceServicePackages(
  workId: string,
  serviceId: string,
  wanted: readonly ServicePackageLink[],
  noPurchase: boolean,
): Promise<ServicePackageLink[]> {
  if (wanted.some(l => l.workId !== workId || l.serviceId !== serviceId)) throw new Error('Gravação de pacotes fora do serviço.');
  const client = getServiceClient();
  const current = (await listServicePackages(workId)).filter(l => l.serviceId === serviceId);
  const byPackage = new Map(current.map(l => [l.packageId, l]));
  const keep = new Set(wanted.map(l => l.packageId));
  const remove = current.filter(l => !keep.has(l.packageId)).map(l => l.id);
  if (remove.length) {
    const { error } = await client.from('lob_service_packages').delete().in('id', remove).eq('work_id', workId);
    check(error, 'apagar de lob_service_packages');
  }
  const insert = wanted.filter(l => !byPackage.has(l.packageId));
  if (insert.length) {
    const { error } = await client.from('lob_service_packages').insert(insert.map(linkToRow));
    check(error, 'gravar em lob_service_packages');
  }
  for (const link of wanted) {
    const existing = byPackage.get(link.packageId);
    if (!existing || (existing.leadTimeDays ?? null) === (link.leadTimeDays ?? null)) continue;
    const { error } = await client
      .from('lob_service_packages')
      .update({ lead_time_days: link.leadTimeDays ?? null })
      .eq('id', existing.id)
      .eq('work_id', workId);
    check(error, 'atualizar lob_service_packages');
  }
  const { error } = await client.from('lob_services').update({ no_purchase: noPurchase }).eq('id', serviceId).eq('work_id', workId);
  check(error, 'atualizar lob_services');
  return (await listServicePackages(workId)).filter(l => l.serviceId === serviceId);
}

// ----- O que a conta das compras lê da Linha de Balanço -----

export interface PurchaseLobSources {
  /** A obra tem as tabelas da Linha de Balanço (0038). */
  available: boolean;
  services: { id: string; name: string; noPurchase: boolean }[];
  activities: PurchaseWorkInput['activities'];
  calendar?: LobCalendar;
}

async function workRows<T>(table: string, columns: string, workId: string, order: string): Promise<T[] | null> {
  const all: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await getServiceClient()
      .from(table)
      .select(columns)
      .eq('work_id', workId)
      .order(order)
      .range(from, from + PAGE - 1);
    if (error) {
      if (missingTable(error.code)) return null;
      // `no_purchase` sem a 0071: a leitura dos serviços volta sem a coluna, e quem chama lê como "false".
      if (missingColumn(error.code)) throw new PurchasesUnavailableError();
      throw new Error(`Falha ao ler ${table}: ${error.message}`);
    }
    all.push(...((data ?? []) as unknown as T[]));
    if (!data || data.length < PAGE) return all;
  }
}

/** Serviços (com a marca "não precisa de compra"), início planejado e real de cada bloco e o calendário da obra.
 * Sem a 0038 volta `available: false`; sem calendário gravado (ou sem a 0056), `calendar` ausente. */
export async function loadPurchaseLobSources(workId: string): Promise<PurchaseLobSources> {
  const [services, activities, calendar] = await Promise.all([
    workRows<{ id: string; name: string; no_purchase: boolean | null }>('lob_services', 'id, name, no_purchase', workId, 'order_index'),
    workRows<{ service_id: string; start_on: string; actual_start: string | null }>(
      'lob_activities',
      'service_id, start_on, actual_start',
      workId,
      'id',
    ),
    getServiceClient().from('lob_calendars').select('weekdays, holidays').eq('work_id', workId).maybeSingle(),
  ]);
  if (!services || !activities) return { available: false, services: [], activities: [] };
  const out: PurchaseLobSources = {
    available: true,
    services: services.map(r => ({ id: r.id, name: r.name, noPurchase: r.no_purchase === true })),
    activities: activities.map(r => ({
      serviceId: r.service_id,
      start: String(r.start_on).slice(0, 10),
      ...(r.actual_start ? { actualStart: String(r.actual_start).slice(0, 10) } : {}),
    })),
  };
  if (!calendar.error && calendar.data) {
    try {
      const row = calendar.data as { weekdays: number[]; holidays: string[] };
      out.calendar = normalizeLobCalendar({
        weekdays: (row.weekdays ?? []).map(Number),
        holidays: (row.holidays ?? []).map(d => String(d).slice(0, 10)),
      });
    } catch (cause) {
      logRouteError('purchases loadPurchaseLobSources (calendário)', cause, { workId });
    }
  }
  return out;
}

/** Obras liberadas à pessoa, só as ativas, em ordem de código (as mesmas da aba Estoque). */
export async function loadPurchaseWorks(workIds: readonly string[]): Promise<{ workId: string; code: string; name: string }[]> {
  if (!workIds.length) return [];
  const { data, error } = await getServiceClient()
    .from('works')
    .select('id,code,name,active')
    .in('id', [...workIds]);
  if (error) throw new Error(`Falha ao ler as obras: ${error.message}`);
  return ((data ?? []) as { id: string; code: string | null; name: string; active: boolean | null }[])
    .filter(work => work.active !== false)
    .map(work => ({ workId: work.id, code: work.code ?? '', name: work.name }))
    .sort((a, b) => a.code.localeCompare(b.code, 'pt-BR') || a.name.localeCompare(b.name, 'pt-BR'));
}

// ----- O que o Quadro de Restrições precisa -----

/** Pacotes de compra e ligações desta obra para o quadro (`PendingResponse.packages` e `servicePackages`): os
 * pacotes ativos e os que algum card da obra usa. `null` = banco sem a 0071 (o quadro segue sem pacote). Outra
 * falha é registrada e também volta `null`: o quadro nunca cai por causa da central de compras. */
export async function loadBoardPackages(
  workId: string,
  usedPackageIds: readonly string[],
): Promise<{ packages: PendingPackage[]; servicePackages: PendingServicePackage[] } | null> {
  try {
    const [packages, links] = await Promise.all([listPurchasePackages(), listServicePackages(workId)]);
    const used = new Set(usedPackageIds);
    return {
      packages: packages.filter(p => p.active || used.has(p.id)).map(toPendingPackage),
      servicePackages: links.map(l => ({
        serviceId: l.serviceId,
        packageId: l.packageId,
        ...(l.leadTimeDays === undefined ? {} : { leadTimeDays: l.leadTimeDays }),
      })),
    };
  } catch (cause) {
    if (!(cause instanceof PurchasesUnavailableError)) logRouteError('pending loadBoardPackages', cause, { workId });
    return null;
  }
}

// ----- Histórico da obra (regra 17) -----

/** Ligar, trocar ou desligar pacote de um serviço entra no histórico da Linha de Balanço da obra
 * (`history_events`, `entity_type = 'lob'`, ação `set_service_packages`), com quem fez e os nomes antes e depois. */
export async function recordServicePackagesHistory(record: LobHistoryRecord): Promise<void> {
  const { error } = await getServiceClient().from('history_events').insert({
    id: record.id,
    entity_id: record.entityId,
    entity_type: record.entityType,
    action: record.action,
    author_id: record.authorId,
    occurred_at: record.occurredAt,
    changes: record.changes,
  });
  if (error) throw new Error(`Falha ao gravar o histórico da ligação de pacotes: ${error.message}`);
}
