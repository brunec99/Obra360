import { NextResponse, type NextRequest } from 'next/server';
import { requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import {
  normalizePackageInput,
  PURCHASES_MIGRATION_MESSAGE,
  type PurchasePackage,
  type PurchasePackagesResponse,
} from '@/domain/purchases';
import { commandContext } from '@/infrastructure/clock';
import { logRouteError } from '@/infrastructure/log';
import {
  insertPurchasePackage,
  listPurchasePackages,
  PurchasesConflictError,
  PurchasesUnavailableError,
  updatePurchasePackage,
} from '@/infrastructure/repositories/supabase/purchases-repository';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

const unavailable = () =>
  NextResponse.json(
    { available: false, packages: [], canEdit: false, message: PURCHASES_MIGRATION_MESSAGE } satisfies PurchasePackagesResponse,
    {
      headers,
    },
  );

/** Cadastro único de pacotes de compra (central de compras, regra 2 do modelo, 09/12/2026): Configurações ›
 * Pacotes de compra. Lê e edita quem tem o módulo `compras` (admin e quem desenvolve sempre têm). Sem a migração
 * 0071 responde `available: false`. */
export async function GET() {
  const gate = await requireModuleAccess('compras');
  if (gate.error) return gate.error;
  const profile = gate.access.profile;
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  try {
    const packages = await listPurchasePackages();
    return NextResponse.json({ available: true, packages, canEdit: true } satisfies PurchasePackagesResponse, { headers });
  } catch (error) {
    if (error instanceof PurchasesUnavailableError) return unavailable();
    logRouteError('GET /api/compras/pacotes', error, { actorId: profile.id });
    return responseError('Não foi possível carregar os pacotes de compra.', 502);
  }
}

/** Cria (sem `id`) ou altera (com `id`) um pacote: nome, etiqueta MAT ou EQP, lead time padrão em dias úteis,
 * palavras para a sugestão e ativo. Pacote não se exclui: desativa, e as ligações que já tem continuam valendo.
 * Devolve o cadastro inteiro atualizado, como o GET. */
export async function POST(request: NextRequest) {
  const gate = await requireModuleAccess('compras');
  if (gate.error) return gate.error;
  const profile = gate.access.profile;
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return responseError('Pedido inválido.', 400);
  const id = typeof body.id === 'string' && body.id ? body.id : undefined;
  let input: ReturnType<typeof normalizePackageInput>;
  try {
    input = normalizePackageInput(body);
  } catch (error) {
    return responseError(error instanceof Error ? error.message : 'Pedido inválido.', 400);
  }
  const ctx = commandContext(profile.id);
  try {
    const current = await listPurchasePackages();
    const sameName = current.find(p => p.id !== id && p.name.localeCompare(input.name, 'pt-BR', { sensitivity: 'base' }) === 0);
    if (sameName) return responseError(`Já existe o pacote "${sameName.name}".`, 409);
    if (id) {
      const existing = current.find(p => p.id === id);
      if (!existing) return responseError('Pacote não encontrado. Recarregue a página.', 404);
      const next: PurchasePackage = { ...existing, ...input, updatedBy: profile.id, updatedAt: ctx.now };
      await updatePurchasePackage(next);
    } else {
      const pkg: PurchasePackage = {
        id: ctx.newId(),
        ...input,
        orderIndex: current.reduce((max, p) => Math.max(max, p.orderIndex), 0) + 1,
        createdBy: profile.id,
        createdAt: ctx.now,
        updatedBy: profile.id,
        updatedAt: ctx.now,
      };
      await insertPurchasePackage(pkg);
    }
    const packages = await listPurchasePackages();
    return NextResponse.json({ available: true, packages, canEdit: true } satisfies PurchasePackagesResponse, { headers });
  } catch (error) {
    if (error instanceof PurchasesUnavailableError) return responseError(error.message, 503);
    if (error instanceof PurchasesConflictError) return responseError(error.message, 409);
    logRouteError('POST /api/compras/pacotes', error, { actorId: profile.id, id });
    return responseError('Não foi possível gravar o pacote de compra. Tente novamente.', 502);
  }
}
