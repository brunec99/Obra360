import { NextResponse, type NextRequest } from 'next/server';
import { getRouteProfile } from '@/infrastructure/auth/supabase-server';
import { randomBytes } from 'node:crypto';
import {
  canManageChecklist,
  canWriteChecklist,
  checklistCommandNeedsAdmin,
  checklistCommandTarget,
  parseChecklistCommand,
  planChecklistCommand,
  type ChecklistMutation,
  type ChecklistTarget,
} from '@/application/use-cases/checklist-commands';
import {
  CHECKLIST_ADMIN_ONLY_MESSAGE,
  CHECKLIST_TST_ONLY_MESSAGE,
  CHECKLIST_WINDOW_DAYS,
  nonConformities,
  shiftDay,
  type ChecklistCommand,
} from '@/domain/equipment-checklist';
import {
  applyChecklistMutation,
  ChecklistConflictError,
  ChecklistUnavailableError,
  findChecklistRun,
  findChecklistWorkId,
  findWorkLabel,
  loadChecklist,
} from '@/infrastructure/repositories/supabase/checklist-repository';
import { notifyChecklistNc } from '@/infrastructure/email/checklist-nc';
import { notifyChecklistEmbargo } from '@/infrastructure/email/checklist-embargo';
import { publicOrigin } from '@/infrastructure/public-origin';
import { commandContext } from '@/infrastructure/clock';
import { logRouteError } from '@/infrastructure/log';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** Um comando da aba 9 por requisição. `?workId=` é a obra aberta na tela: é a obra que volta na resposta
 * e, nos comandos de modelo (lista única, sem obra), a que serve de conferência de acesso. Só TST e admin
 * gravam inspeções (`canWriteChecklist`); o cadastro é só do admin (`canManageChecklist`, 12/11/2026). A
 * inspeção pode trazer a assinatura e as fotos em base64 no próprio comando. Aplica as regras (`planChecklistCommand`) sobre os dados atuais, grava e
 * devolve a obra já atualizada, no mesmo formato do GET. */
export async function POST(request: NextRequest) {
  const profile = await getRouteProfile().catch(() => null);
  if (!profile) return responseError('Perfil não provisionado. Contate o gestor.', 403);
  if (!canWriteChecklist(profile)) return responseError(CHECKLIST_TST_ONLY_MESSAGE, 403);

  const workId = request.nextUrl.searchParams.get('workId') ?? '';
  let command: ChecklistCommand;
  let target: ChecklistTarget;
  try {
    command = parseChecklistCommand(await request.json().catch(() => null));
    target = checklistCommandTarget(command);
  } catch (error) {
    return responseError(error instanceof Error ? error.message : 'Comando inválido.', 400);
  }
  // Cadastro (modelos, equipamentos, link do QR) é só do admin; o TST grava e corrige inspeções.
  if (checklistCommandNeedsAdmin(command) && !canManageChecklist(profile)) return responseError(CHECKLIST_ADMIN_ONLY_MESSAGE, 403);
  if (!workId) return responseError('Obra não informada.', 400);
  if (!profile.workIds.includes(workId)) return responseError('Você não tem acesso a esta obra.', 403);
  // O comando que traz a obra tem de ser da obra aberta: a resposta é dela, e o acesso conferido também.
  if ('workId' in command && command.workId !== workId) return responseError('O comando é de outra obra. Recarregue a página.', 400);

  try {
    // Equipamento ou inspeção de outra obra conta como não encontrado: a tela só manda o que está nela.
    if ('table' in target && (await findChecklistWorkId(target.table, target.id)) !== workId)
      return responseError('Registro não encontrado. Recarregue a página.', 404);

    const context = { ...commandContext(profile.id), actorName: profile.name, newToken: () => randomBytes(24).toString('base64url') };
    const since = shiftDay(context.today, -CHECKLIST_WINDOW_DAYS);
    const current = await loadChecklist(workId, since);
    // Inspeção mais antiga que a janela carregada: entra à parte, para a edição e a exclusão a encontrarem.
    if ('table' in target && target.table === 'runs' && !current.runs.some(r => r.id === target.id)) {
      const old = await findChecklistRun(target.id);
      if (old) current.runs.push(old);
    }
    let mutation: ChecklistMutation;
    try {
      mutation = planChecklistCommand(current, command, context, workId);
    } catch (error) {
      // O planejador é puro: tudo o que ele recusa é regra de negócio, com mensagem para o usuário.
      return responseError(error instanceof Error ? error.message : 'Comando inválido.', 400);
    }
    // Defesa extra: a gravação de equipamento e inspeção não pode sair da obra aberta.
    if (mutation.workId !== undefined && mutation.workId !== workId) return responseError('Você não tem acesso a esta obra.', 403);
    await applyChecklistMutation(mutation);
    // Inspeção nova com item não conforme: avisa por e-mail os TSTs da obra (17/11/2026) e, quando ela leva um
    // item à 3ª não conformidade seguida no mesmo lugar, manda o e-mail de embargo aos TSTs e engenheiros
    // (01/12/2026; a sequência conta as inspeções da janela carregada antes da gravação mais a nova). Os avisos
    // nunca derrubam a gravação; a edição de uma inspeção já feita não avisa de novo. Desde 23/12/2026 os avisos
    // saem junto com a releitura da obra, em vez de segurá-la: a rota só espera os dois terminarem.
    const created = mutation.insert.runs[0];
    const notices =
      created && nonConformities(created) > 0
        ? (async () => {
            const equipment = current.equipment.find(e => e.id === created.equipmentId);
            const work = await findWorkLabel(workId).catch(() => null);
            const notice = {
              run: created,
              equipment: { name: equipment?.name ?? '' },
              workName: work?.name ?? '',
              origin: publicOrigin(request.headers, request.nextUrl.origin, process.env.PUBLIC_SITE_URL),
              route: 'POST /api/checklist/commands',
            };
            await Promise.all([notifyChecklistNc(notice), notifyChecklistEmbargo({ ...notice, runs: current.runs })]);
          })()
        : Promise.resolve();
    const [fresh] = await Promise.all([loadChecklist(workId, since), notices]);
    return NextResponse.json(
      { available: true, canEdit: true, canManage: canManageChecklist(profile), today: context.today, ...fresh },
      { headers },
    );
  } catch (error) {
    if (error instanceof ChecklistUnavailableError) return responseError(error.message, 503);
    if (error instanceof ChecklistConflictError) return responseError(error.message, 409);
    logRouteError('POST /api/checklist/commands', error, { actorId: profile.id, workId, type: command.type });
    return responseError('Não foi possível gravar a alteração. Tente novamente.', 502);
  }
}
