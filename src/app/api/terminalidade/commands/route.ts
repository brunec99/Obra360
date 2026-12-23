import { NextResponse } from 'next/server';
import { getRouteProfile, requireModuleAccess } from '@/infrastructure/auth/supabase-server';
import {
  parseTerminalityCommand,
  planTerminalityCommand,
  terminalityCommandTarget,
  terminalityLeanResult,
  type TerminalityMutation,
} from '@/application/use-cases/terminality-commands';
import type { TerminalityCommand } from '@/domain/terminality';
import {
  applyMutation,
  findWorkIdForEntity,
  loadTerminality,
  photoFilesExist,
  TerminalityConflictError,
  terminalityFromRow,
  terminalityToRow,
  TerminalityUnavailableError,
  withSignedUrls,
} from '@/infrastructure/repositories/supabase/terminality-repository';
import { commandContext } from '@/infrastructure/clock';
import { logRouteError } from '@/infrastructure/log';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** Um comando da aba 5 por requisição. Descobre a obra do comando, confere o acesso, aplica as
 * regras (`planTerminalityCommand`) sobre os dados atuais da obra, grava e devolve a obra já
 * atualizada, para a tela não precisar de outra leitura.
 *
 * Resposta enxuta (23/12/2026): com `?lean=1`, que a tela do computador manda, o comando de pendência ou de foto
 * devolve só as pendências em que mexeu, com as fotos delas assinadas (`{ available, lean: true, itemIds, items,
 * photos }`), sem reler a obra nem reassinar todas as fotos; a tela troca isso no que já tem
 * (`mergeTerminalityLean`). Sem o parâmetro (modo de campo, aba aberta de antes da publicação) a resposta é a de
 * sempre, e continua sendo a de sempre nos comandos de cadastro (pavimentos, unidades, tipos, responsáveis), na
 * edição em lote grande e na repetição que não grava nada. */
export async function POST(request: Request) {
  // Liberada por pessoa desde 08/11/2026: o proxy já barra quem não tem o módulo; a rota confere de novo.
  const gate = await requireModuleAccess('terminalidade');
  if (gate.error) return gate.error;
  const profile = await getRouteProfile().catch(() => null);
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  if (profile.role === 'viewer') return responseError('Seu perfil permite apenas consulta.', 403);

  const wantsLean = new URL(request.url).searchParams.get('lean') === '1';
  let command: TerminalityCommand;
  let target: ReturnType<typeof terminalityCommandTarget>;
  try {
    command = parseTerminalityCommand(await request.json().catch(() => null));
    target = terminalityCommandTarget(command);
  } catch (error) {
    return responseError(error instanceof Error ? error.message : 'Comando inválido.', 400);
  }

  try {
    const workId = 'workId' in target ? target.workId : await findWorkIdForEntity(target.table, target.id);
    if (!workId) return responseError('Registro não encontrado. Recarregue a página.', 404);
    if (!profile.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);

    const current = await loadTerminality(workId);
    let mutation: TerminalityMutation;
    try {
      mutation = planTerminalityCommand(current, command, commandContext(profile.id));
    } catch (error) {
      // O planejador é puro: tudo o que ele recusa é regra de negócio, com mensagem para o usuário.
      return responseError(error instanceof Error ? error.message : 'Comando inválido.', 400);
    }
    // Defesa extra: o planejador só enxerga a obra carregada, mas a gravação não pode sair dela.
    if (mutation.workId !== workId) return responseError('Você não tem acesso a esta obra.', 403);
    // O planejador não enxerga o Storage: a foto só entra no banco se os dois arquivos já subiram.
    if (command.type === 'add_photo') {
      const photo = mutation.insert.photos[0];
      if (!photo || !(await photoFilesExist(photo))) return responseError('Envie a foto antes de registrá-la.', 400);
    }
    await applyMutation(mutation);
    // Resposta enxuta: o que foi gravado passa pelo mesmo mapeador da leitura (ida e volta pela linha do banco),
    // junto com as fotos que as pendências tocadas já tinham, e só essas fotos são assinadas.
    const lean = wantsLean ? terminalityLeanResult(current, mutation) : null;
    if (lean) {
      const signed = await withSignedUrls({
        floors: [],
        units: [],
        types: [],
        people: [],
        items: lean.items.map(item => terminalityFromRow.items(terminalityToRow.items(item))),
        photos: lean.photos.map(photo => terminalityFromRow.photos(terminalityToRow.photos(photo))),
      });
      return NextResponse.json(
        { available: true, lean: true, itemIds: lean.itemIds, items: signed.items, photos: signed.photos },
        { headers },
      );
    }
    const fresh = await withSignedUrls(await loadTerminality(workId));
    return NextResponse.json({ available: true, ...fresh }, { headers });
  } catch (error) {
    if (error instanceof TerminalityUnavailableError) return responseError(error.message, 503);
    if (error instanceof TerminalityConflictError) return responseError(error.message, 409);
    logRouteError('POST /api/terminalidade/commands', error, { actorId: profile.id, type: command.type });
    return responseError('Não foi possível gravar a alteração. Tente novamente.', 502);
  }
}
