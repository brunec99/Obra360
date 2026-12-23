import { createHash } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import {
  findOperatorResend,
  operatorRunId,
  parseOperatorRun,
  planOperatorRun,
  type ChecklistMutation,
} from '@/application/use-cases/checklist-commands';
import {
  CHECKLIST_TOKEN,
  CHECKLIST_WINDOW_DAYS,
  nonConformities,
  operatorDues,
  shiftDay,
  type ChecklistData,
  type ChecklistEquipment,
  type ChecklistRun,
  type OperatorChecklistView,
  type OperatorRunInput,
} from '@/domain/equipment-checklist';
import {
  applyChecklistMutation,
  ChecklistConflictError,
  ChecklistUnavailableError,
  findChecklistRun,
  findEquipmentByToken,
  findWorkLabel,
  loadEquipmentChecklist,
} from '@/infrastructure/repositories/supabase/checklist-repository';
import { notifyChecklistNc } from '@/infrastructure/email/checklist-nc';
import { notifyChecklistEmbargo } from '@/infrastructure/email/checklist-embargo';
import { publicOrigin } from '@/infrastructure/public-origin';
import { commandContext } from '@/infrastructure/clock';
import { logRouteError } from '@/infrastructure/log';
import { readTextLimited } from '@/infrastructure/http/read-limited';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };
const responseError = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
const unavailable = (reason: 'not_found' | 'inactive' | 'unavailable') =>
  NextResponse.json({ available: false, reason } satisfies OperatorChecklistView, { headers });

/** Quem grava pelo link não tem perfil: a autoria fica marcada assim, e o nome do operador vai na inspeção. */
const LINK_ACTOR = 'qr';
/** Corpo máximo do envio: 4 fotos comprimidas, a assinatura e as respostas. */
const MAX_BODY = 6 * 1024 * 1024;
/** Freio por link: o segredo é a única chave, então um link não aceita mais que isto. Em memória, por
 * processo — o sistema roda num servidor só. */
const WINDOW_MS = 10 * 60 * 1000;
const MAX_POSTS = 20;
const posts = new Map<string, number[]>();
function throttled(token: string): boolean {
  const now = Date.now();
  const recent = (posts.get(token) ?? []).filter(at => now - at < WINDOW_MS);
  if (recent.length >= MAX_POSTS) {
    posts.set(token, recent);
    return true;
  }
  recent.push(now);
  posts.set(token, recent);
  if (posts.size > 5000) for (const [key, times] of posts) if (!times.some(at => now - at < WINDOW_MS)) posts.delete(key);
  return false;
}

/** O que a tela do operador recebe, montado do que já foi lido: só este equipamento e os checklists dele. */
const viewOf = (
  equipment: ChecklistEquipment,
  data: ChecklistData,
  work: { code: string; name: string } | null,
  today: string,
): OperatorChecklistView => ({
  available: true,
  today,
  work: work ?? { code: '', name: '' },
  equipment: { name: equipment.name, equipmentType: equipment.equipmentType },
  dues: operatorDues(data, equipment.id, today),
});

/** Lê só o equipamento do QR (22/12/2026): os modelos e as inspeções DELE (`loadEquipmentChecklist`), e não mais o
 * checklist inteiro da obra, que vinha com todos os equipamentos e 120 dias de inspeções de cada um. */
async function viewFor(equipment: ChecklistEquipment, today: string): Promise<OperatorChecklistView> {
  const [data, work] = await Promise.all([
    loadEquipmentChecklist(equipment, shiftDay(today, -CHECKLIST_WINDOW_DAYS)),
    findWorkLabel(equipment.workId),
  ]);
  return viewOf(equipment, data, work, today);
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

/** A resposta de sucesso do envio, para a inspeção recém-gravada e para o reenvio da que já estava gravada. `data`
 * é o que foi lido antes (as inspeções deste equipamento), e a tela atualizada sai dele mais a inspeção, sem ler o
 * banco de novo: a resposta ao operador não espera outra ida ao banco nem falha depois de a inspeção estar gravada.
 *
 * Com item não conforme, os TSTs da obra recebem um e-mail (17/11/2026). `notified` diz ao operador se o aviso
 * saiu; com zero (nenhum TST marcado na obra, fila fora do ar), a tela manda avisar pessoalmente. Se a inspeção
 * leva um item à 3ª não conformidade seguida no mesmo lugar, sai também o e-mail de embargo aos TSTs e engenheiros
 * (01/12/2026), contando as inspeções lidas antes da gravação mais a nova. No reenvio os avisos são chamados de
 * novo de propósito: a chave de cada e-mail leva a inspeção e a pessoa, então nada sai repetido, e o aviso que não
 * tinha entrado na fila na primeira vez (o processo caiu no meio) entra agora. */
async function savedResponse(request: NextRequest, equipment: ChecklistEquipment, data: ChecklistData, run: ChecklistRun, today: string) {
  const work = await findWorkLabel(equipment.workId).catch(() => null);
  let notified = 0;
  if (nonConformities(run) > 0) {
    const notice = {
      run,
      equipment,
      workName: work?.name ?? '',
      origin: publicOrigin(request.headers, request.nextUrl.origin, process.env.PUBLIC_SITE_URL),
      route: 'POST /api/publico/checklist',
    };
    [notified] = await Promise.all([notifyChecklistNc(notice), notifyChecklistEmbargo({ ...notice, runs: data.runs })]);
  }
  const runs = data.runs.some(other => other.id === run.id) ? data.runs : [...data.runs, run];
  return NextResponse.json(
    {
      view: viewOf(equipment, { ...data, runs }, work, today),
      saved: {
        modelName: run.modelName,
        at: run.createdAt,
        nonConformities: nonConformities(run),
        location: run.location,
        notified: notified > 0,
      },
    },
    { headers },
  );
}

/** O checklist de equipamentos pelo QR (12/11/2026), SEM login: o segredo do endereço identifica o
 * equipamento, e a resposta traz só ele — obra, nome, tipo e os checklists com a situação do período. O
 * proxy deixa `/api/publico/` passar sem sessão; nada aqui lê perfil. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!CHECKLIST_TOKEN.test(token)) return unavailable('not_found');
  try {
    const equipment = await findEquipmentByToken(token);
    if (!equipment) return unavailable('not_found');
    if (!equipment.active) return unavailable('inactive');
    return NextResponse.json(await viewFor(equipment, commandContext(LINK_ACTOR).today), { headers });
  } catch (error) {
    if (error instanceof ChecklistUnavailableError) return unavailable('unavailable');
    logRouteError('GET /api/publico/checklist', error, {});
    return responseError('Não foi possível carregar o checklist. Tente de novo.', 502);
  }
}

/** Registra UMA inspeção nova, de hoje, de um checklist deste equipamento, com nome, empresa e assinatura
 * (`planOperatorRun`); o mesmo checklist aceita mais de uma no dia, uma por pessoa que usa o equipamento. Obra, equipamento, data e autoria são do servidor; o corpo só traz o modelo, as
 * respostas, o nome, a empresa, a assinatura e as fotos. Devolve a tela atualizada.
 *
 * O reenvio do MESMO preenchimento (22/12/2026: o sinal caiu depois de gravar, a página recarregou e o rascunho
 * voltou) responde com o sucesso da inspeção que já está gravada, sem gravar outra (`findOperatorResend`). O
 * aparelho manda um id do preenchimento, e o id da inspeção sai dele, do equipamento e do conteúdo
 * (`operatorRunId`): a chave primária da tabela é a garantia, sem coluna nova. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!CHECKLIST_TOKEN.test(token)) return responseError('Link inválido. Leia o QR do equipamento de novo.', 404);
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return responseError('Envio grande demais. Remova uma foto.', 413);
  if (throttled(token)) return responseError('Muitos envios por este link. Aguarde alguns minutos.', 429);

  let input: OperatorRunInput;
  try {
    // Leitura com corte: sem `Content-Length`, `request.text()` guardaria um envio de qualquer tamanho.
    const raw = await readTextLimited(request, MAX_BODY);
    if (raw === null) return responseError('Envio grande demais. Remova uma foto.', 413);
    input = parseOperatorRun(JSON.parse(raw));
  } catch (error) {
    return responseError(
      error instanceof SyntaxError ? 'Envio inválido.' : error instanceof Error ? error.message : 'Envio inválido.',
      400,
    );
  }

  try {
    const equipment = await findEquipmentByToken(token);
    if (!equipment) return responseError('Link inválido. Leia o QR do equipamento de novo.', 404);
    const runId = operatorRunId(equipment.id, input, sha256);
    const context = { ...commandContext(LINK_ACTOR), ...(runId ? { runId } : {}) };
    // Só as inspeções deste equipamento: é o que as regras do link, o freio do envio dobrado e a sequência do
    // embargo (mesmo equipamento, checklist e local) olham.
    const data = await loadEquipmentChecklist(equipment, shiftDay(context.today, -CHECKLIST_WINDOW_DAYS));
    // O link do equipamento desativado segue fechado também para o reenvio: cai na recusa de sempre do planejador.
    const again = equipment.active ? findOperatorResend(data, input, context, equipment) : undefined;
    if (again) return await savedResponse(request, equipment, data, again, context.today);
    let mutation: ChecklistMutation;
    try {
      mutation = planOperatorRun(data, input, context, equipment);
    } catch (error) {
      return responseError(error instanceof Error ? error.message : 'Envio inválido.', 400);
    }
    try {
      await applyChecklistMutation(mutation);
    } catch (error) {
      // Dois envios do mesmo preenchimento ao mesmo tempo: o outro gravou primeiro (a linha com este id já
      // existe, ou a foto dele já está no bucket). Se a inspeção com o id deste envio está lá e é deste
      // equipamento, é o mesmo preenchimento: sucesso. Qualquer outra falha segue como antes.
      const twin = runId ? await findChecklistRun(runId).catch(() => null) : null;
      if (!twin || twin.equipmentId !== equipment.id || twin.source !== 'link') throw error;
      return await savedResponse(request, equipment, data, twin, context.today);
    }
    return await savedResponse(request, equipment, data, mutation.insert.runs[0], context.today);
  } catch (error) {
    if (error instanceof ChecklistUnavailableError)
      return responseError('O checklist pelo QR ainda não está disponível. Avise o técnico de segurança.', 503);
    if (error instanceof ChecklistConflictError) return responseError('Este checklist acabou de ser preenchido. Atualize a página.', 409);
    logRouteError('POST /api/publico/checklist', error, {});
    return responseError('Não foi possível enviar. Confira a internet e tente de novo.', 502);
  }
}
