import { NextResponse } from 'next/server';
import { getRouteProfile } from '@/infrastructure/auth/supabase-server';
import {
  UserClassRuleError,
  UserClassesUnavailableError,
  createUserClass,
  deleteUserClass,
  listUserClasses,
  replaceUserClasses,
  setClassesBatch,
  setUserClass,
  updateUserClass,
} from '@/infrastructure/repositories/supabase/user-class-repository';
import { logRouteError } from '@/infrastructure/log';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLASS_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Classes de usuário (20/12/2026, migração 0083). Só administradores. GET lista as classes; POST, com `action`:
 *
 *   create   { name, description?, modules?, copyFrom? }   nova classe (copyFrom = "Duplicar")
 *   update   { classId, name?, description?, modules? }    salva a classe e recalcula quem a tem
 *   delete   { classId }                                   só sem membros
 *   assign   { userId, classId, enabled }                  célula da visão Classes; a última classe não sai
 *   replace  { userId, classIds }                          "Aplicar" a sugestão de quem está com o acesso anterior
 *   batch    { userIds, classIds, enabled }                barra de seleção em lote
 *
 * Toda resposta traz a lista de classes e, quando alguém mudou, `users` com as classes e os módulos novos dessas
 * pessoas: a tela os aplica por cima do planejamento carregado, sem baixá-lo de novo. */
export async function GET() {
  const profile = await getRouteProfile().catch(() => null);
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  if (profile.role !== 'admin') return responseError('Só administradores veem as classes de usuário.', 403);
  try {
    return NextResponse.json({ classes: await listUserClasses() }, { headers });
  } catch (error) {
    if (error instanceof UserClassesUnavailableError) return NextResponse.json({ classes: [], unavailable: true }, { headers });
    logRouteError('GET /api/admin/classes', error, { actorId: profile.id });
    return responseError('Não foi possível ler as classes de usuário. Tente novamente.', 502);
  }
}

type Body = Record<string, unknown>;
const ids = (value: unknown, pattern: RegExp) =>
  Array.isArray(value) && value.every(v => typeof v === 'string' && pattern.test(v)) ? [...new Set(value as string[])] : null;

export async function POST(request: Request) {
  const profile = await getRouteProfile().catch(() => null);
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  if (profile.role !== 'admin') return responseError('Só administradores mudam as classes de usuário.', 403);

  const body = (await request.json().catch(() => null)) as Body | null;
  const action = typeof body?.action === 'string' ? body.action : '';
  const classId = typeof body?.classId === 'string' && CLASS_ID.test(body.classId) ? body.classId : '';
  const userId = typeof body?.userId === 'string' && UUID.test(body.userId) ? body.userId : '';

  try {
    let extra: Record<string, unknown> = {};
    switch (action) {
      case 'create': {
        const created = await createUserClass(
          { name: body!.name, description: body!.description, modules: body!.modules, copyFrom: body!.copyFrom },
          profile.id,
        );
        extra = { classId: created.id };
        break;
      }
      case 'update': {
        if (!classId) return responseError('Classe não informada.', 400);
        const { affected } = await updateUserClass(
          classId,
          { name: body!.name, description: body!.description, modules: body!.modules },
          profile.id,
        );
        extra = { affected: affected.length, users: affected };
        break;
      }
      case 'delete':
        if (!classId) return responseError('Classe não informada.', 400);
        await deleteUserClass(classId);
        break;
      case 'assign':
        if (!userId) return responseError('Usuário não informado.', 400);
        if (!classId) return responseError('Classe não informada.', 400);
        if (typeof body!.enabled !== 'boolean') return responseError('Informe se a classe entra ou sai.', 400);
        extra = { users: await setUserClass(userId, classId, body!.enabled) };
        break;
      case 'replace': {
        if (!userId) return responseError('Usuário não informado.', 400);
        const list = ids(body!.classIds, CLASS_ID);
        if (!list) return responseError('Lista de classes inválida.', 400);
        extra = { users: await replaceUserClasses(userId, list) };
        break;
      }
      case 'batch': {
        const users = ids(body!.userIds, UUID);
        const list = ids(body!.classIds, CLASS_ID);
        if (!users?.length) return responseError('Selecione ao menos um usuário.', 400);
        if (!list?.length) return responseError('Escolha ao menos uma classe.', 400);
        if (typeof body!.enabled !== 'boolean') return responseError('Informe se as classes entram ou saem.', 400);
        const changed = await setClassesBatch(users, list, body!.enabled);
        extra = { changed: changed.length, users: changed };
        break;
      }
      default:
        return responseError('Ação desconhecida.', 400);
    }
    return NextResponse.json({ classes: await listUserClasses(), ...extra }, { headers });
  } catch (error) {
    if (error instanceof UserClassRuleError) return responseError(error.message, 400);
    if (error instanceof UserClassesUnavailableError) return responseError(error.message, 503);
    logRouteError('POST /api/admin/classes', error, { actorId: profile.id, action, classId, userId });
    return responseError('Não foi possível gravar as classes de usuário. Tente novamente.', 502);
  }
}
