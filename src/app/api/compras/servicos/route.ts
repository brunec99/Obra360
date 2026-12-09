import { NextResponse, type NextRequest } from 'next/server';
import { hasSectionAccess } from '@/application/module-access';
import { requireModuleAccess, type RouteAccess } from '@/infrastructure/auth/supabase-server';
import type { LobHistoryRecord } from '@/application/use-cases/lob-history';
import {
  firstBlocks,
  normalizeServicePackagesCommand,
  PURCHASES_MIGRATION_MESSAGE,
  suggestPackages,
  type PurchasePackage,
  type ServicePackageLink,
  type ServicePackagesEntry,
  type ServicePackagesResponse,
} from '@/domain/purchases';
import { commandContext } from '@/infrastructure/clock';
import { logRouteError } from '@/infrastructure/log';
import {
  listPurchasePackages,
  listServiceNamesForWorks,
  listServicePackagesForWorks,
  loadPurchaseLobSources,
  loadPurchaseWorks,
  PurchasesConflictError,
  PurchasesUnavailableError,
  recordServicePackagesHistory,
  replaceServicePackages,
} from '@/infrastructure/repositories/supabase/purchases-repository';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
const unavailable = () =>
  NextResponse.json({ available: false, message: PURCHASES_MIGRATION_MESSAGE } satisfies ServicePackagesResponse, { headers });

/** Quem pode ligar e desligar pacotes (regra 3 do modelo): quem tem o módulo Compras e quem edita a Linha de
 * Balanço da obra (módulo Longo prazo, fora o papel consulta). */
const canEditLinks = (access: RouteAccess) =>
  hasSectionAccess('compras', access) || (hasSectionAccess('longo-prazo', access) && access.profile?.role !== 'viewer');

/** Os serviços da obra com os pacotes ligados, a marca "não precisa de compra" e as sugestões (regra 4): pelo nome
 * (palavras do pacote) e por um serviço de mesmo nome já ligado em OUTRA obra que a pessoa vê. */
async function buildResponse(workId: string, access: RouteAccess): Promise<ServicePackagesResponse> {
  const profile = access.profile!;
  const others = profile.workIds.filter(id => id !== workId);
  const [lob, packages, links, otherLinks, otherNames, works] = await Promise.all([
    loadPurchaseLobSources(workId),
    listPurchasePackages(),
    listServicePackagesForWorks([workId]),
    listServicePackagesForWorks(others),
    listServiceNamesForWorks(others),
    loadPurchaseWorks(others),
  ]);
  const workLabel = new Map(works.map(w => [w.workId, w.code || w.name]));
  const nameOf = new Map(otherNames.map(s => [s.id, s]));
  const elsewhere = otherLinks.flatMap(link => {
    const service = nameOf.get(link.serviceId);
    return service ? [{ serviceName: service.name, packageId: link.packageId, workLabel: workLabel.get(link.workId) ?? '' }] : [];
  });
  const first = firstBlocks(lob.activities);
  const services: ServicePackagesEntry[] = lob.services.map(service => {
    const own = links.filter(l => l.serviceId === service.id);
    const block = first.get(service.id);
    return {
      id: service.id,
      name: service.name,
      ...(block ? { start: block.start } : {}),
      started: block?.started ?? false,
      noPurchase: service.noPurchase,
      links: own,
      suggestions:
        service.noPurchase || own.length
          ? suggestPackages(
              service.name,
              packages,
              elsewhere,
              own.map(l => l.packageId),
            )
          : suggestPackages(service.name, packages, elsewhere),
    };
  });
  return {
    available: true,
    workId,
    services,
    packages,
    ...(lob.calendar ? { calendar: lob.calendar } : {}),
    canEdit: canEditLinks(access),
  };
}

/** GET /api/compras/servicos?workId= — a tela "Ligar serviços" da aba Compras e o painel do bloco da aba 1.1. Lê
 * quem tem o módulo Compras ou o Longo prazo, e a obra. Sem a 0071 responde `available: false`. */
export async function GET(request: NextRequest) {
  const workId = request.nextUrl.searchParams.get('workId') ?? '';
  if (!workId) return responseError('Obra não informada.', 400);
  const gate = await requireModuleAccess('compras', 'longo-prazo');
  if (gate.error) return gate.error;
  const { access } = gate;
  const profile = access.profile;
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  if (!profile.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);
  try {
    return NextResponse.json(await buildResponse(workId, access), { headers });
  } catch (error) {
    if (error instanceof PurchasesUnavailableError) return unavailable();
    logRouteError('GET /api/compras/servicos', error, { actorId: profile.id, workId });
    return responseError('Não foi possível carregar os pacotes dos serviços.', 502);
  }
}

/** POST /api/compras/servicos?workId= — grava os pacotes de UM serviço (`ServicePackagesCommand`): lista inteira
 * (vazia desliga tudo), lead time próprio por ligação e a marca "não precisa de compra". Pacote precisa existir e
 * estar ativo (um inativo só continua se já estava ligado). Grava no histórico da obra quem fez e os nomes antes e
 * depois (regra 17). Devolve a obra como o GET. */
export async function POST(request: NextRequest) {
  const workId = request.nextUrl.searchParams.get('workId') ?? '';
  if (!workId) return responseError('Obra não informada.', 400);
  const gate = await requireModuleAccess('compras', 'longo-prazo');
  if (gate.error) return gate.error;
  const { access } = gate;
  const profile = access.profile;
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  if (!profile.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);
  if (!canEditLinks(access))
    return responseError('Só quem tem o módulo Compras ou edita a Linha de Balanço liga pacotes aos serviços.', 403);
  let command: ReturnType<typeof normalizeServicePackagesCommand>;
  try {
    command = normalizeServicePackagesCommand(await request.json().catch(() => null));
  } catch (error) {
    return responseError(error instanceof Error ? error.message : 'Pedido inválido.', 400);
  }
  const ctx = commandContext(profile.id);
  try {
    const [lob, packages, current] = await Promise.all([
      loadPurchaseLobSources(workId),
      listPurchasePackages(),
      listServicePackagesForWorks([workId]),
    ]);
    const service = lob.services.find(s => s.id === command.serviceId);
    if (!service) return responseError('Serviço não encontrado nesta obra. Recarregue a página.', 404);
    const byId = new Map<string, PurchasePackage>(packages.map(p => [p.id, p]));
    const before = current.filter(l => l.serviceId === service.id);
    const wasLinked = new Set(before.map(l => l.packageId));
    const wanted: ServicePackageLink[] = [];
    for (const item of command.packages) {
      const pkg = byId.get(item.packageId);
      if (!pkg) return responseError('Pacote de compra não encontrado. Recarregue a página.', 400);
      if (!pkg.active && !wasLinked.has(pkg.id)) return responseError(`O pacote ${pkg.name} está inativo.`, 400);
      const existing = before.find(l => l.packageId === pkg.id);
      wanted.push({
        id: existing?.id ?? ctx.newId(),
        workId,
        serviceId: service.id,
        packageId: pkg.id,
        ...(item.leadTimeDays === undefined || item.leadTimeDays === null ? {} : { leadTimeDays: item.leadTimeDays }),
        createdBy: existing?.createdBy ?? profile.id,
        createdAt: existing?.createdAt ?? ctx.now,
      });
    }
    const after = await replaceServicePackages(workId, service.id, wanted, command.noPurchase);
    const names = (list: readonly ServicePackageLink[]) =>
      list.map(l => byId.get(l.packageId)?.name ?? 'pacote excluído').sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const changed =
      names(before).join('|') !== names(after).join('|') ||
      service.noPurchase !== command.noPurchase ||
      before.some(b => (b.leadTimeDays ?? null) !== (after.find(a => a.packageId === b.packageId)?.leadTimeDays ?? null));
    if (changed) {
      const record: LobHistoryRecord = {
        id: ctx.newId(),
        entityId: workId,
        entityType: 'lob',
        action: 'set_service_packages',
        authorId: profile.id,
        occurredAt: ctx.now,
        changes: {
          v: 1,
          serviceId: service.id,
          name: service.name,
          purchase: { from: names(before), to: names(after), noPurchase: command.noPurchase },
          blocks: [],
          blocksTotal: 0,
          links: { added: 0, removed: 0, updated: 0 },
        },
      };
      // O histórico nunca derruba a gravação: a falha vira uma linha de log.
      await recordServicePackagesHistory(record).catch((cause: unknown) =>
        logRouteError('POST /api/compras/servicos (histórico)', cause, { actorId: profile.id, workId, serviceId: service.id }),
      );
    }
    return NextResponse.json(await buildResponse(workId, access), { headers });
  } catch (error) {
    if (error instanceof PurchasesUnavailableError) return responseError(error.message, 503);
    if (error instanceof PurchasesConflictError) return responseError(error.message, 409);
    logRouteError('POST /api/compras/servicos', error, { actorId: profile.id, workId, serviceId: command.serviceId });
    return responseError('Não foi possível gravar os pacotes do serviço. Tente novamente.', 502);
  }
}
