import { NextResponse, type NextRequest } from 'next/server';
import { getRouteProfile } from '@/infrastructure/auth/supabase-server';
import {
  assertResolveOnlyCommand,
  canResolveSafety,
  canWriteSafety,
  parseSafetyCommand,
  planSafetyCommand,
  safetyCommandTarget,
  safetyLeanResult,
  type SafetyMutation,
  type SafetyTarget,
} from '@/application/use-cases/safety-commands';
import { SAFETY_TST_ONLY_MESSAGE, type SafetyCommand } from '@/domain/safety';
import {
  applyMutation,
  findWorkIdForEntity,
  listInspectors,
  loadSafety,
  photoFilesExist,
  SafetyConflictError,
  safetyFromRow,
  safetyToRow,
  SafetyUnavailableError,
  withSignedUrls,
} from '@/infrastructure/repositories/supabase/safety-repository';
import { findWorkLabel } from '@/infrastructure/repositories/supabase/checklist-repository';
import { notifySafetyReopen } from '@/infrastructure/email/safety-reopen';
import { publicOrigin } from '@/infrastructure/public-origin';
import { commandContext } from '@/infrastructure/clock';
import { logRouteError } from '@/infrastructure/log';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** Um comando da aba 6 por requisição. Reabrir exige justificativa e avisa os TSTs da obra por e-mail (09/12/2026). `?workId=` é a obra aberta na tela: é a obra que volta na resposta
 * e, nos comandos de tipo (lista única, sem obra), a que serve de conferência de acesso. Só quem é TST
 * ou admin grava (`canWriteSafety`); quem tem a liberação "Concluir apontamentos" (`canResolveSafety`) só
 * envia a foto da correção e finaliza apontamento em aberto (`assertResolveOnlyCommand`). Aplica as regras (`planSafetyCommand`) sobre os dados atuais,
 * grava e devolve a obra já atualizada, no mesmo formato do GET.
 *
 * Resposta enxuta (23/12/2026): com `&lean=1`, que a tela do computador manda, o comando de apontamento ou de foto
 * devolve só os apontamentos em que mexeu, com as fotos deles assinadas (`{ available, lean: true, itemIds, items,
 * photos }`), sem reler a obra nem reassinar todas as fotos; a tela troca isso no que já tem (`mergeSafetyLean`).
 * Sem o parâmetro (modo de campo, aba aberta de antes da publicação) a resposta é a de sempre, e continua sendo a
 * de sempre nos comandos de tipo, na edição em lote grande e na repetição que não grava nada. */
export async function POST(request: NextRequest) {
  const profile = await getRouteProfile().catch(() => null);
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  if (!canResolveSafety(profile)) return responseError(SAFETY_TST_ONLY_MESSAGE, 403);
  const resolveOnly = !canWriteSafety(profile);

  const workId = request.nextUrl.searchParams.get('workId') ?? '';
  const wantsLean = request.nextUrl.searchParams.get('lean') === '1';
  let command: SafetyCommand;
  let target: SafetyTarget;
  try {
    command = parseSafetyCommand(await request.json().catch(() => null));
    target = safetyCommandTarget(command);
  } catch (error) {
    return responseError(error instanceof Error ? error.message : 'Comando inválido.', 400);
  }
  if (!workId) return responseError('Obra não informada.', 400);
  if (!profile.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);
  // O comando que traz a obra tem de ser da obra aberta: a resposta é dela, e o acesso conferido também.
  if ('workId' in target && target.workId !== workId) return responseError('O comando é de outra obra. Recarregue a página.', 400);

  try {
    if ('table' in target) {
      // Apontamento ou foto de outra obra conta como não encontrado: a tela só manda o que está nela.
      const owner = await findWorkIdForEntity(target.table === 'photos' ? 'photos' : 'items', target.id);
      if (owner !== workId) return responseError('Registro não encontrado. Recarregue a página.', 404);
    }

    const current = await loadSafety(workId);
    if (resolveOnly) {
      try {
        assertResolveOnlyCommand(current, command);
      } catch (error) {
        return responseError(error instanceof Error ? error.message : SAFETY_TST_ONLY_MESSAGE, 403);
      }
    }
    let mutation: SafetyMutation;
    try {
      mutation = planSafetyCommand(current, command, commandContext(profile.id));
    } catch (error) {
      // O planejador é puro: tudo o que ele recusa é regra de negócio, com mensagem para o usuário.
      return responseError(error instanceof Error ? error.message : 'Comando inválido.', 400);
    }
    // Defesa extra: o planejador só enxerga a obra carregada, mas a gravação não pode sair dela.
    if (mutation.workId !== undefined && mutation.workId !== workId) return responseError('Você não tem acesso a esta obra.', 403);
    // O planejador não enxerga o Storage: a foto só entra no banco se os dois arquivos já subiram.
    if (command.type === 'add_photo') {
      const photo = mutation.insert.photos[0];
      if (!photo || !(await photoFilesExist(photo))) return responseError('Envie a foto antes de registrá-la.', 400);
    }
    await applyMutation(mutation);
    // Reabertura (09/12/2026, pedido da equipe de SST): a justificativa já está gravada; avisa por e-mail os TSTs da
    // obra, menos quem reabriu. O aviso nunca derruba o comando (falha vira log) e, desde 23/12/2026, sai junto com
    // a montagem da resposta, em vez de segurá-la: a rota só espera os dois terminarem. A repetição do mesmo pedido
    // não grava nada (`mutation.update.items` vazio) e por isso não avisa de novo.
    const reopened = command.type === 'reopen_item' ? mutation.update.items[0] : undefined;
    const before = reopened ? current.items.find(item => item.id === reopened.id) : undefined;
    const notice =
      reopened && before
        ? (async () => {
            const work = await findWorkLabel(workId).catch(() => null);
            await notifySafetyReopen({
              item: reopened,
              previous: before,
              workName: work?.name ?? '',
              typeName: current.types.find(type => type.id === reopened.typeId)?.name ?? '',
              actorId: profile.id,
              actorName: profile.name,
              origin: publicOrigin(request.headers, request.nextUrl.origin, process.env.PUBLIC_SITE_URL),
              route: 'POST /api/seguranca/commands',
            });
          })().catch(error => logRouteError('POST /api/seguranca/commands (e-mail)', error, { workId, itemId: reopened.id }))
        : Promise.resolve();

    // Resposta enxuta: o que foi gravado passa pelo mesmo mapeador da leitura (ida e volta pela linha do banco),
    // junto com as fotos que os apontamentos tocados já tinham, e só essas fotos são assinadas.
    const lean = wantsLean ? safetyLeanResult(current, mutation) : null;
    if (lean) {
      const [signed] = await Promise.all([
        withSignedUrls({
          types: [],
          items: lean.items.map(item => safetyFromRow.items(safetyToRow.items(item))),
          photos: lean.photos.map(photo => safetyFromRow.photos(safetyToRow.photos(photo))),
        }),
        notice,
      ]);
      return NextResponse.json(
        { available: true, lean: true, itemIds: lean.itemIds, items: signed.items, photos: signed.photos },
        { headers },
      );
    }
    const [fresh, inspectors] = await Promise.all([loadSafety(workId).then(withSignedUrls), listInspectors(workId), notice]);
    return NextResponse.json(
      { available: true, canEdit: canWriteSafety(profile), canResolve: canResolveSafety(profile), inspectors, ...fresh },
      { headers },
    );
  } catch (error) {
    if (error instanceof SafetyUnavailableError) return responseError(error.message, 503);
    if (error instanceof SafetyConflictError) return responseError(error.message, 409);
    logRouteError('POST /api/seguranca/commands', error, { actorId: profile.id, workId, type: command.type });
    return responseError('Não foi possível gravar a alteração. Tente novamente.', 502);
  }
}
