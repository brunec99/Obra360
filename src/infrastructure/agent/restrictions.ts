import { pendingSourceOptions } from '../../application/use-cases/pending-commands';
import type { RestrictionLoad, RestrictionLoader } from '../../application/use-cases/agent-restriction-tools';
import { hasSectionAccess, type ModuleAccess } from '../../application/module-access';
import type { PendingSourceOptions } from '../../domain/pending-board';
import { listPeople, loadPendingCards, loadSourceOptions, PendingUnavailableError } from '../repositories/supabase/pending-repository';
import { loadBoardPackages } from '../repositories/supabase/purchases-repository';
import { logRouteError } from '../log';

/** Quadro de Restrições para a Claudia (24/11/2026): os cards, as pessoas da obra e as tarefas e serviços a
 * que um card pode ser ligado — as mesmas leituras da tela do quadro (`GET /api/pendencias` e
 * `/api/pendencias/origens`), sem checklists nem conversa. Lê só quando uma ferramenta de restrição é
 * chamada, uma vez por pergunta. Mesma porta do quadro: módulo `restricoes` liberado para a pessoa (a obra
 * a rota já conferiu). Se a leitura das tarefas e dos serviços falhar, o quadro segue sem ligação
 * (restrição avulsa), como o formulário da tela.
 *
 * Central de compras (09/12/2026): junto vêm os pacotes de compra (ativos e os usados por algum card da obra)
 * e as ligações serviço × pacote desta obra, a mesma leitura de `GET /api/pendencias` (`loadBoardPackages`),
 * para a proposta da Claudia escolher o pacote do card MAT ou EQP ligado a serviço da Linha de Balanço. Sem a
 * migração 0071 (ou com falha nessa leitura), `loadBoardPackages` volta `null` e o quadro segue sem pacote,
 * como a tela. */
export function createRestrictionLoader(workId: string, access: ModuleAccess): RestrictionLoader {
  let pending: Promise<RestrictionLoad> | undefined;
  const load = async (): Promise<RestrictionLoad> => {
    if (!hasSectionAccess('restricoes', access)) return { ok: false, reason: 'sem_acesso' };
    try {
      const sources = loadSourceOptions(workId)
        .then(pendingSourceOptions)
        .catch((error): PendingSourceOptions => {
          logRouteError('agente restrições (origens)', error, { workId });
          return { tasks: [], services: [] };
        });
      const [cards, people, options] = await Promise.all([loadPendingCards(workId), listPeople(workId), sources]);
      // Os pacotes dependem dos cards (os inativos só entram quando algum card da obra os usa).
      const board = await loadBoardPackages(
        workId,
        cards.map(card => card.packageId).filter((id): id is string => !!id),
      );
      return {
        ok: true,
        value: {
          cards,
          people,
          tasks: options.tasks,
          services: options.services,
          ...(board ? { packages: board.packages, servicePackages: board.servicePackages } : {}),
        },
      };
    } catch (error) {
      if (error instanceof PendingUnavailableError) return { ok: false, reason: 'indisponivel' };
      throw error;
    }
  };
  return () => {
    if (!pending) {
      pending = load();
      // Erro não fica guardado: a próxima chamada tenta de novo.
      pending.catch(() => (pending = undefined));
    }
    return pending;
  };
}
