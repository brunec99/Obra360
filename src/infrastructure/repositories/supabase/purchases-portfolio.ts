import type { PendingPerson } from '../../../domain/pending-board';
import {
  computePurchaseRows,
  firstBlocks,
  PURCHASES_MIGRATION_MESSAGE,
  type PurchasesPortfolioResponse,
  type PurchasesPortfolioWork,
  type PurchaseWorkInput,
} from '../../../domain/purchases';
import { todayInSaoPaulo } from '../../clock';
import { logRouteError } from '../../log';
import { listPeople, loadPendingCards, PendingUnavailableError } from './pending-repository';
import { mapLimited } from './portfolio-sources';
import {
  listPurchasePackages,
  listServicePackagesForWorks,
  loadPurchaseLobSources,
  loadPurchaseWorks,
  PurchasesUnavailableError,
} from './purchases-repository';

/** Obras lidas ao mesmo tempo (a Linha de Balanço, os cards e as pessoas de cada uma). */
const WORK_CONCURRENCY = 4;

export interface PurchasesPortfolioRequest {
  /** Obras liberadas à pessoa (o admin tem todas); só as ativas entram. */
  workIds: readonly string[];
  actorId: string;
  /** Quem pediu pode criar card (módulo Quadro de Restrições). */
  canCreateCards: boolean;
  /** Quem pediu edita pacotes e ligações (módulo Compras). */
  canEdit: boolean;
  /** Para o log: a rota ou o serviço que pediu. */
  label: string;
}

/** As compras previstas de todas as obras ativas liberadas à pessoa, numa leitura só (central de compras, fase 1,
 * 09/12/2026, regra 15 do modelo). Para cada obra lê a Linha de Balanço (serviços, primeiro bloco de cada um,
 * calendário), as ligações serviço × pacote, os cards do quadro (com a data viva) e as pessoas da obra; a conta é
 * de `computePurchaseRows`. Serve à rota `GET /api/compras/geral`, ao PDF, ao resumo semanal e à Claudia.
 *
 * Sem a migração 0071 responde `available: false`. A obra cuja leitura falha sai da lista (`failedWorks`) sem
 * derrubar as outras; a obra sem Linha de Balanço fica na lista das obras, sem compras; o quadro sem a 0043 (ou
 * com falha de leitura) deixa a obra sem cards, nunca sem compras. */
export async function readPurchasesPortfolio(request: PurchasesPortfolioRequest): Promise<PurchasesPortfolioResponse> {
  const { workIds: wanted, actorId, canCreateCards, canEdit, label } = request;
  try {
    const works = await loadPurchaseWorks(wanted);
    const workIds = works.map(w => w.workId);
    const [packages, links] = await Promise.all([listPurchasePackages(), listServicePackagesForWorks(workIds)]);
    const reads = await mapLimited(works, WORK_CONCURRENCY, async work => {
      try {
        const [lob, cards, people] = await Promise.all([
          loadPurchaseLobSources(work.workId),
          loadPendingCards(work.workId).catch((cause: unknown) => {
            if (!(cause instanceof PendingUnavailableError)) logRouteError(label, cause, { actorId, workId: work.workId, part: 'cards' });
            return [];
          }),
          listPeople(work.workId),
        ]);
        return { ok: true as const, lob, cards, people };
      } catch (cause) {
        if (cause instanceof PurchasesUnavailableError) throw cause;
        logRouteError(label, cause, { actorId, workId: work.workId });
        return { ok: false as const };
      }
    });
    const inputs: PurchaseWorkInput[] = [];
    const people: Record<string, PendingPerson[]> = {};
    const failedWorks: string[] = [];
    const summaries: PurchasesPortfolioWork[] = works.map((work, index) => {
      const read = reads[index];
      const own = links.filter(l => l.workId === work.workId);
      if (!read.ok) {
        failedWorks.push(work.workId);
        return { ...work, lobAvailable: false, servicesTotal: 0, servicesUnlinked: 0, canCreateCards };
      }
      people[work.workId] = read.people;
      inputs.push({
        workId: work.workId,
        code: work.code,
        name: work.name,
        ...(read.lob.calendar ? { calendar: read.lob.calendar } : {}),
        services: read.lob.services,
        activities: read.lob.activities,
        links: own,
        cards: read.cards,
        people: read.people,
      });
      const first = firstBlocks(read.lob.activities);
      const linked = new Set(own.map(l => l.serviceId));
      const withBlocks = read.lob.services.filter(s => first.has(s.id));
      return {
        ...work,
        lobAvailable: read.lob.available && read.lob.services.length > 0,
        servicesTotal: withBlocks.length,
        servicesUnlinked: withBlocks.filter(s => !linked.has(s.id) && !s.noPurchase).length,
        canCreateCards,
      };
    });
    const today = todayInSaoPaulo();
    return {
      available: true,
      today,
      works: summaries,
      packages,
      rows: computePurchaseRows(inputs, packages, today),
      people,
      canEdit,
      failedWorks,
    };
  } catch (error) {
    if (error instanceof PurchasesUnavailableError) return { available: false, message: PURCHASES_MIGRATION_MESSAGE };
    throw error;
  }
}
