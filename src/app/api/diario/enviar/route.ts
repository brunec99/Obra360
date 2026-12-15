import { NextResponse } from 'next/server';
import { crewsOfDay, markDailyReportError, markDailyReportSent } from '@/application/use-cases/daily-report-commands';
import { dailyCrewsBlocking, type DailyPhoto, type DailyReport, type DailySendResult } from '@/domain/daily-report';
import { siengeEquipmentMode } from '@/domain/sienge-account';
import { buildSiengeDailyReport, describeSiengeUser, excludedConfirmMessage } from '@/domain/sienge-daily-report';
import { DAILY_UUID, dailyBody, dailyError, dailyGate, dailyHeaders, dailyText } from '@/infrastructure/daily-report-support';
import { siengeAccountConfigured, siengeNotConfiguredMessage, SiengeError } from '@/infrastructure/integrations/sienge/client';
import {
  createDailyReport,
  findDailyReportByDate,
  findSiengeUser,
  listDailyReportTypes,
  listDailyResources,
} from '@/infrastructure/integrations/sienge/daily-report';
import { logRouteError } from '@/infrastructure/log';
import {
  DailyReportConflictError,
  DailyReportUnavailableError,
  forceDailyReportSent,
  loadCompanyLinks,
  loadDailyLocals,
  loadDailyReportById,
  loadSiengeLink,
  loadSiengeUserCode,
  saveDailyReportAccount,
  saveDailyReportRow,
  saveDailySentCrews,
} from '@/infrastructure/repositories/supabase/daily-report-repository';
import { HeadcountUnavailableError, loadHeadcountRange } from '@/infrastructure/repositories/supabase/headcount-repository';

export const runtime = 'nodejs';
export const maxDuration = 120;

const ROUTE = 'POST /api/diario/enviar';
const pendingIds = (photos: readonly DailyPhoto[]) => photos.filter(photo => photo.siengeStatus !== 'sent').map(photo => photo.id);
const SENDING = 'Este diário está sendo enviado ou foi alterado por outra pessoa. Recarregue a página e confira antes de enviar de novo.';

/** Envia o diário ao Sienge (`{ workId, reportId }`), só a pedido de quem clicou em "Enviar". As fotos
 * sobem depois, uma a uma, por `/api/diario/enviar/foto`: a resposta diz quais faltam.
 *
 * O cuidado todo é não criar diário em dobro nem deixar diário órfão no Sienge:
 * 1. diário já enviado só devolve as fotos pendentes (clicar de novo não cria outro);
 * 2. o corpo sai de `buildSiengeDailyReport`, o mesmo que a tela mostrou na conferência; bloqueio → 400. Antes dele,
 *    a mão de obra: dia sem equipe no histograma (a lista de presença do dia não foi copiada) não vai (04/12/2026);
 * 3. pergunta ao Sienge se a obra já tem diário na data → 409;
 * 4. "reserva" o envio subindo a versão do diário: dois cliques ao mesmo tempo, só um passa;
 * 5. cria no Sienge (uma tentativa só) e grava "enviado" IMEDIATAMENTE; se essa gravação falhar, tenta a
 *    marcação sem versão e, no pior caso, registra no log o número do diário criado;
 * 6. recusa do Sienge fica em `lastError` e a resposta de erro leva `report`, já na versão nova.
 *
 * Desde 05/12/2026 o envio vai ao Sienge da conta da obra (o Tauá, à Dreamis), e a conta fica gravada no diário
 * antes da criação lá: as fotos e a reabertura usam a conta do diário. Na Dreamis a mão de obra e o equipamento
 * vão por insumo do orçamento (`dailyMode` 'resource'). Desde 08/12/2026 o modo da mão de obra é o da OBRA
 * (`loadSiengeLink().crewMode`, escolhido em Configurações: o Brizz, da ATR, vai por função e insumo) e o do
 * equipamento continua o da conta (`siengeEquipmentMode`).
 *
 * Desde 14/12/2026 (modelo "empresa sem ligação", regras 10 e 11): a empresa sem ligação nem nome igual vai no coringa
 * da conta, com os nomes nas observações; sem coringa, ela fica de fora e o envio só passa com `confirmExcluded: true`
 * ("Enviar mesmo assim" na conferência). A mão de obra como foi fica em `sent_crews` (0077). */
export async function POST(request: Request) {
  const gate = await dailyGate('write');
  if (gate instanceof NextResponse) return gate;
  const { profile } = gate;
  const body = await dailyBody(request);
  if (!body) return dailyError('Corpo da requisição inválido.', 400);
  const workId = dailyText(body.workId);
  const reportId = dailyText(body.reportId);
  const confirmExcluded = body.confirmExcluded === true;
  if (!workId) return dailyError('Obra não informada.', 400);
  if (!DAILY_UUID.test(reportId)) return dailyError('Diário não informado.', 400);
  if (!profile.workIds.includes(workId)) return dailyError('Você não tem acesso a esta obra.', 403);
  const context = { actorId: profile.id, workId, reportId };

  let claimed: DailyReport | null = null;
  try {
    const current = await loadDailyReportById(reportId);
    if (!current || current.report.workId !== workId) return dailyError('Diário não encontrado. Recarregue a página.', 404);
    const { report, photos } = current;
    if (report.status === 'sent')
      return NextResponse.json({ report, pendingPhotoIds: pendingIds(photos) } satisfies DailySendResult, { headers: dailyHeaders });

    // A mão de obra do diário vem da lista de presença do Histograma (2.2): sem equipe no dia, não vai ao Sienge.
    const crews = crewsOfDay((await loadHeadcountRange(workId, report.date, report.date)).entries, report.date);
    const missingCrews = dailyCrewsBlocking(report.date, crews);
    if (missingCrews) return dailyError(missingCrews, 400, { blocking: [missingCrews] });
    const { account, buildingId: siengeBuildingId, crewMode: dailyMode } = await loadSiengeLink(workId);
    if (!siengeAccountConfigured(account)) return dailyError(siengeNotConfiguredMessage(account), 503);
    // O modo da mão de obra é o da obra (Configurações, 08/12/2026); o do equipamento, o da conta.
    const equipmentMode = siengeEquipmentMode(account);

    const [locals, companyLinks, siengeUserCode, crewTypes] = await Promise.all([
      loadDailyLocals(workId),
      loadCompanyLinks(account),
      loadSiengeUserCode(profile.id, account),
      // Sem os tipos de equipe (ou, na Dreamis, os insumos de mão de obra) a mão de obra iria sem o que casa pelo
      // nome: aqui o Sienge é obrigatório.
      dailyMode === 'resource'
        ? siengeBuildingId === null
          ? []
          : listDailyResources(siengeBuildingId, account).then(lists => lists.crewTypes)
        : listDailyReportTypes(account).then(types => types.crewTypes),
    ]);
    const built = buildSiengeDailyReport({
      report,
      crews,
      photos,
      support: { siengeBuildingId, locals, companyLinks, crewTypes, siengeUserCode, dailyMode, equipmentMode },
    });
    if (built.blocking.length || !built.body || siengeBuildingId === null)
      return dailyError(built.blocking[0] ?? 'O diário não está pronto para o envio.', 400, { blocking: built.blocking });
    // Quem fica de fora do Sienge só sai com o "Enviar mesmo assim" marcado (a lista pode ter mudado depois da conferência).
    if (built.excluded.people > 0 && !confirmExcluded) {
      const message = excludedConfirmMessage(built.excluded, dailyMode);
      return dailyError(message, 400, { blocking: [message], excluded: built.excluded });
    }

    // O login ligado precisa continuar ativo no Sienge: desativado depois da ligação, o diário sairia assinado
    // por quem não tem mais acesso. Se a lista do Sienge não responder, segue (o login foi conferido ao ligar).
    const responsible = await findSiengeUser(siengeUserCode, { account }).catch(() => undefined);
    if (responsible !== undefined) {
      const check = describeSiengeUser(siengeUserCode, responsible);
      if (check.state !== 'found') {
        const message = `Seu usuário do Sienge (${check.code}) não pode assinar o diário. ${check.message} Corrija em "Ligações com o Sienge".`;
        return dailyError(message, 400, { blocking: [message] });
      }
    }

    const existing = await findDailyReportByDate(siengeBuildingId, report.date, account);
    if (existing !== null)
      return dailyError(
        `O Sienge já tem um diário desta obra nesta data (nº ${existing}). Abra-o no Sienge ou peça a um administrador.`,
        409,
        { siengeId: existing },
      );

    // A reserva: quem perde a corrida (segundo clique, outra aba) para aqui, antes de falar com o Sienge.
    claimed = { ...report, version: report.version + 1 };
    try {
      await saveDailyReportRow(claimed, report.version);
    } catch (error) {
      claimed = null;
      if (error instanceof DailyReportConflictError) return dailyError(SENDING, 409);
      throw error;
    }
    // A conta antes da criação: se o Sienge criar e a marcação falhar, a reabertura ainda sabe onde excluir.
    await saveDailyReportAccount(report.id, account);

    let siengeId: number;
    try {
      siengeId = await createDailyReport(built.body, account);
    } catch (error) {
      if (!(error instanceof SiengeError)) throw error;
      // Sem resposta ou erro interno do Sienge: não se sabe se ele gravou. A leitura pode repetir; como a
      // conferência de instantes atrás não achou diário na data e o envio está reservado, o que aparecer
      // agora é o que este envio criou.
      const uncertain = error.upstream === 0 || error.upstream >= 500;
      const created = uncertain ? await findDailyReportByDate(siengeBuildingId, report.date, account).catch(() => null) : null;
      if (created === null) {
        const refused = markDailyReportError(claimed, error.message, new Date().toISOString());
        const saved = await saveDailyReportRow(refused, claimed.version).then(
          () => true,
          cause => {
            logRouteError(ROUTE, cause, { ...context, step: 'gravar a recusa do Sienge' });
            return false;
          },
        );
        return dailyError(error.message, error.status, { report: saved ? refused : claimed });
      }
      siengeId = created;
    }

    // O Sienge criou: registrar aqui é a prioridade, antes de qualquer outra coisa.
    const sent = { siengeBuildingId, siengeId, actorId: profile.id, now: new Date().toISOString() };
    const done = markDailyReportSent(claimed, sent);
    // A foto da mão de obra no envio vai à parte e nunca derruba: o diário já está no Sienge.
    const snapshot = saveDailySentCrews(report.id, built.lines);
    try {
      await saveDailyReportRow(done, claimed.version);
    } catch (cause) {
      // Alguém salvou o rascunho no meio do envio: marca só as colunas do envio, sem conferir a versão.
      const forced = await forceDailyReportSent(report.id, { ...sent, version: done.version + 1 }).catch(() => false);
      if (!forced) {
        // O caso que deixa diário órfão no Sienge: fica no log com o número, para excluir lá à mão.
        logRouteError(ROUTE, cause, { ...context, step: 'DIARIO CRIADO NO SIENGE E NAO REGISTRADO', account, siengeBuildingId, siengeId });
        return dailyError(
          `O diário foi criado no Sienge (nº ${siengeId}), mas não foi possível registrar o envio aqui. Não envie de novo: avise o administrador.`,
          502,
          { siengeId },
        );
      }
      await snapshot;
      const reread = await loadDailyReportById(report.id);
      if (reread)
        return NextResponse.json({ report: reread.report, pendingPhotoIds: pendingIds(reread.photos) } satisfies DailySendResult, {
          headers: dailyHeaders,
        });
    }
    await snapshot;
    return NextResponse.json({ report: done, pendingPhotoIds: pendingIds(photos) } satisfies DailySendResult, { headers: dailyHeaders });
  } catch (error) {
    if (error instanceof DailyReportUnavailableError || error instanceof HeadcountUnavailableError) return dailyError(error.message, 503);
    if (error instanceof DailyReportConflictError) return dailyError(error.message, 409);
    // Falha do Sienge antes de criar (tipos, conferência por data): nada foi gravado lá.
    if (error instanceof SiengeError) return dailyError(error.message, error.status, claimed ? { report: claimed } : {});
    logRouteError(ROUTE, error, context);
    return dailyError('Não foi possível enviar o diário ao Sienge. Tente novamente.', 502, claimed ? { report: claimed } : {});
  }
}
