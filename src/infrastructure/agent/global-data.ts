import type { PlanningData, User } from '../../domain/entities';
import type { LongTermPlanDocument } from '../../domain/long-term-plan';
import { buildBriefing, type AgentBriefing, type BriefingLevel } from '../../domain/agent-briefing';
import { addDays, startOfWeek } from '../../domain/validation';
import { DAILY_REMINDER_LOOKBACK_DAYS, dailyResponsibleBlock } from '../../domain/daily-reminder';
import { hasSectionAccess } from '../../application/module-access';
import { scopePlanning, slimForModules } from '../../application/use-cases/scope-planning';
import { getPlanning, type Planning } from '../../application/use-cases/get-planning';
import type { PlanningRepository } from '../../application/ports/planning-repository';
import type { ToolContext } from '../../application/use-cases/agent-tools';
import type { AgentDataLoader, WorkSettingsInfo } from '../../application/use-cases/agent-global-tools';
import type { PeriodSelection } from '../../modules/dashboard/period';
import { SupabasePlanningRepository } from '../repositories/supabase/planning-repository';
import { getServiceClient } from '../repositories/supabase/client';
import { loadTerminality, TerminalityUnavailableError } from '../repositories/supabase/terminality-repository';
import { loadSafety, SafetyUnavailableError } from '../repositories/supabase/safety-repository';
import { loadLob, loadLobCalendar, LobUnavailableError } from '../repositories/supabase/lob-repository';
import { listLobHistory } from '../repositories/supabase/lob-history-repository';
import { StockUnavailableError } from '../repositories/supabase/stock-repository';
import { readStock } from '../integrations/sienge/stock-read';
import { listStockEntriesForWorks, StockEntryUnavailableError } from '../repositories/supabase/stock-entry-repository';
import type { StockEntriesState } from '../../application/use-cases/agent-module-reports';
import { stockEntrySince, stockEntryWindow } from '../../domain/stock-entry-report';
import { DailyReportUnavailableError, loadDailyRange, loadSiengeLink } from '../repositories/supabase/daily-report-repository';
import {
  DailyResponsiblesUnavailableError,
  loadDailyResponsibles,
  loadPeopleByIds,
} from '../repositories/supabase/daily-responsible-repository';
import type { DailyRead } from '../../application/use-cases/agent-daily-report';
import { atrSiengeBuildingId } from '../../domain/sienge-account';
import { createFvsReader } from '../integrations/fvs/client';
import type { FvsRequest } from '../../domain/fvs';
import { readDashboardExtras } from '../repositories/supabase/dashboard-extras';
import { readPortfolioSources } from '../repositories/supabase/portfolio-sources';
import { loadPresenceRange, PresenceDashboardUnavailableError } from '../repositories/supabase/presence-dashboard-repository';
import { buildPresenceBlock } from '../../modules/dashboard/presence-panel';
import type { PresenceInput } from '../../application/use-cases/agent-presence-report';
import { createRestrictionLoader } from './restrictions';
import { readSupplyPortfolio } from '../repositories/supabase/supply-portfolio';
import { CostControlUnavailableError, loadCostControl } from '../repositories/supabase/cost-control-repository';
import type { CostRead } from '../../application/use-cases/agent-cost-report';
import { composePortfolio, portfolioRange, portfolioText } from '../../modules/dashboard/portfolio/compose';

/** Dados da Claudia geral (08/11/2026). Cada ferramenta pede só a obra e o módulo de que precisa, e o
 * carregador lê sob demanda, guardando o que já leu durante a pergunta (uma pergunta pode chamar
 * `listar_semana` e `resumo_obra` da mesma obra, ou o panorama e o detalhe de uma obra). Nada aqui
 * sobrevive à requisição. Os recortes são os mesmos das rotas de cada módulo: obras da pessoa
 * (`scopePlanning`), módulos liberados (`slimForModules` para quem não desenvolve) e as mesmas leituras
 * de terminalidade, segurança e Linha de Balanço que as telas usam. */

export interface LoaderAccess {
  profile: User;
  developer: boolean;
  modules: string[];
  today: string;
}

const SECTION_OF: Record<BriefingLevel, string> = { longo: 'longo-prazo', medio: 'medio-prazo', curto: 'curto-prazo' };
const ALL_LEVELS: BriefingLevel[] = ['longo', 'medio', 'curto'];

/** Guarda a promessa (e não o valor): duas ferramentas da mesma volta pedindo a mesma obra fazem uma leitura só. */
function memo<T>(load: (key: string) => Promise<T>): (key: string) => Promise<T> {
  const cache = new Map<string, Promise<T>>();
  return key => {
    let pending = cache.get(key);
    if (!pending) {
      pending = load(key);
      cache.set(key, pending);
      // Erro não fica guardado: a próxima chamada tenta de novo.
      pending.catch(() => cache.delete(key));
    }
    return pending;
  };
}

/** Repositório de leitura para `getPlanning`, que só usa o snapshot. */
const readOnly = (data: PlanningData): PlanningRepository =>
  ({
    getSnapshot: async () => data,
    transaction: async () => {
      throw new Error('Somente leitura.');
    },
    commit: async () => {
      throw new Error('Somente leitura.');
    },
  }) as unknown as PlanningRepository;

/** `null` quando a tabela do módulo ainda não existe (migração não aplicada). */
async function orUnavailable<T>(load: () => Promise<T>, unavailable: new () => Error): Promise<T | null> {
  try {
    return await load();
  } catch (cause) {
    if (cause instanceof unavailable) return null;
    throw cause;
  }
}

export function createAgentDataLoader(access: LoaderAccess): AgentDataLoader {
  const { profile, developer, modules, today } = access;
  const levels = ALL_LEVELS.filter(level => hasSectionAccess(SECTION_OF[level], { developer, modules }));
  const allowed = new Set(profile.workIds);
  const repository = new SupabasePlanningRepository();
  const trim = (data: PlanningData) => (developer ? data : slimForModules(data, modules));
  const guard = (workId: string) => {
    if (!allowed.has(workId)) throw new Error('Obra fora do acesso da pessoa.');
  };

  /** Snapshot recortado de um conjunto de obras (chave = ids ordenados). */
  const snapshot = memo(async (key: string) => trim(scopePlanning(await repository.getSnapshot({ workIds: key.split(',') }), profile.id)));
  const workData = (workId: string) => {
    guard(workId);
    return snapshot(workId);
  };

  const longTermPlan = memo(async (workId: string): Promise<LongTermPlanDocument | undefined> => {
    if (!levels.includes('longo')) return undefined;
    const { data, error } = await getServiceClient().from('long_term_plans').select('document').eq('work_id', workId).maybeSingle();
    if (error || !data?.document || typeof data.document !== 'object') return undefined;
    return data.document as LongTermPlanDocument;
  });
  const settings = memo(async (workId: string): Promise<WorkSettingsInfo> => {
    const { data, error } = await getServiceClient().from('work_settings').select('*').eq('work_id', workId).maybeSingle();
    if (error || !data) return {};
    const row = data as { week_one_start?: string | null; place?: string | null };
    return {
      ...(row.week_one_start ? { weekOne: startOfWeek(row.week_one_start) } : {}),
      ...(row.place ? { place: row.place } : {}),
    };
  });

  /** Linha de Balanço da obra: a de `consultar_lob`, a do dossiê e a de `listar_servicos_macro` (01/12/2026). */
  const lobOf = memo(async (workId: string) => {
    guard(workId);
    if (!developer && !modules.includes('longo-prazo')) return null;
    return orUnavailable(() => loadLob(workId), LobUnavailableError);
  });

  const workContext = memo(async (workId: string): Promise<ToolContext> => {
    const [data, plan, info] = await Promise.all([workData(workId), longTermPlan(workId), settings(workId)]);
    return {
      data,
      workId,
      today,
      actor: { id: profile.id, role: profile.role },
      levels,
      weekOne: info.weekOne,
      longTermPlan: plan,
      // Linha de Balanço (01/12/2026): lida só quando listar_servicos_macro pede.
      lob: () => lobOf(workId),
      newId: () => crypto.randomUUID(),
      // Quadro de Restrições (24/11/2026): lido só quando listar_restricoes ou propor_restricoes pedem.
      restrictions: createRestrictionLoader(workId, { developer, modules }),
    };
  });

  /** Nomes dos perfis, lidos uma vez por pergunta, para o relatório da segurança dizer quem lançou. */
  const userNames = memo(async (): Promise<{ id: string; name: string }[]> => {
    const { data, error } = await getServiceClient().from('profiles').select('id, name');
    return error ? [] : ((data ?? []) as { id: string; name: string }[]);
  });

  // FVS (01/12/2026): um leitor por pergunta, com a chave do servidor. A obra da FVS sai da obra do Obra 360 (nome,
  // sigla e empreendimento do Sienge), já conferida contra as obras da pessoa por `guard`.
  const readFvs = createFvsReader();
  const fvsKey = memo(async (workId: string) => {
    const [{ data, error }, siengeBuildingId] = await Promise.all([
      getServiceClient().from('works').select('name, code').eq('id', workId).maybeSingle(),
      // A FVS guarda o código do Sienge da ATR: o empreendimento 1 da Dreamis (Tauá) não pode casar com a obra 1 da ATR.
      loadSiengeLink(workId).then(atrSiengeBuildingId, () => null),
    ]);
    if (error || !data) throw new Error(`Obra ${workId} não encontrada para ler a FVS.`);
    const row = data as { name: string | null; code: string | null };
    return { name: row.name ?? '', code: row.code ?? '', siengeBuildingId };
  });

  const planningOf = memo(async (key: string): Promise<Planning> => getPlanning(readOnly(await snapshot(key)), today));

  // Cronograma de suprimentos (15/12/2026, no lugar da central de compras de 09/12): a mesma leitura da aba
  // Suprimentos do Dashboard geral (`GET /api/suprimentos/geral` → `readSupplyPortfolio`), de todas as obras
  // liberadas à pessoa numa vez só, memorizada por pergunta. Só para quem tem o módulo Suprimentos (chave `compras`;
  // `null` sem ele, como as outras leituras opcionais). `canEdit: false`: a Claudia só lê. Sem a migração 0078 a
  // resposta vem com `available: false`, e a ferramenta repassa a mensagem.
  const supplyOf = memo(async () => {
    if (!hasSectionAccess('compras', { developer, modules })) return null;
    return readSupplyPortfolio({ workIds: profile.workIds, actorId: profile.id, canEdit: false, label: 'agente suprimentos' });
  });

  return {
    workContext,
    briefing: async (workId: string): Promise<AgentBriefing> => {
      const [ctx, lob] = await Promise.all([
        workContext(workId),
        levels.includes('longo')
          ? lobOf(workId).then(
              value => ({ ok: true as const, value }),
              () => ({ ok: false as const }),
            )
          : { ok: true as const, value: null },
      ]);
      return buildBriefing({
        data: ctx.data,
        workId,
        today,
        levels,
        longTermPlan: ctx.longTermPlan,
        weekOne: ctx.weekOne,
        // Linha de Balanço (01/12/2026): obra só com ela não sai como "sem plano de longo prazo".
        ...(lob.ok ? (lob.value ? { lob: lob.value } : {}) : { lobUnread: true }),
      });
    },
    planning: async (workId: string) => {
      guard(workId);
      return planningOf(workId);
    },
    terminality: memo(async (workId: string) => {
      guard(workId);
      return orUnavailable(() => loadTerminality(workId), TerminalityUnavailableError);
    }),
    safety: memo(async (workId: string) => {
      guard(workId);
      const [data, users] = await Promise.all([orUnavailable(() => loadSafety(workId), SafetyUnavailableError), userNames('')]);
      // O apontamento guarda só o id de quem lançou: o relatório procura o nome em `users`, como o "Apontado por" da tela.
      return data ? Object.assign(data, { users }) : null;
    }),
    lob: lobOf,
    // Histórico da Linha de Balanço (25/11/2026): o mesmo recorte de acesso da leitura acima.
    lobHistory: async (workId: string, limit: number) => {
      guard(workId);
      if (!developer && !modules.includes('longo-prazo')) return null;
      return listLobHistory(workId, limit);
    },
    // Estoque (aba 3.5, 30/11/2026): só para quem tem o módulo liberado, como a rota /api/estoque. A posição
    // vem do Sienge, pela mesma leitura (e a mesma memória de 15 minutos) da tela; obra que o Sienge não
    // deixou ler volta com a situação em `sienge`, e o relatório diz o motivo.
    stock: memo(async (workId: string) => {
      guard(workId);
      if (!hasSectionAccess('estoque', { developer, modules })) return null;
      return orUnavailable(() => readStock(workId, { actorId: profile.id }), StockUnavailableError);
    }),
    // Entradas de nota (aba 3.5, 07/12/2026): o mesmo recorte do estoque (a visão "Entradas" abre para quem tem o
    // módulo, inclusive o papel consulta). Vêm do banco do Obra 360, dos últimos 90 dias; sem a migração 0069 a
    // resposta diz que a entrada de nota não está disponível, e o resto do estoque sai normalmente.
    stockEntries: memo(async (workId: string): Promise<StockEntriesState | null> => {
      guard(workId);
      if (!hasSectionAccess('estoque', { developer, modules })) return null;
      const { from } = stockEntryWindow(today);
      try {
        return { status: 'ok', from, records: await listStockEntriesForWorks([workId], stockEntrySince(from)) };
      } catch (cause) {
        if (cause instanceof StockEntryUnavailableError) return { status: 'unavailable' };
        throw cause;
      }
    }),
    fvs: async (workId: string, request: FvsRequest) => {
      guard(workId);
      return readFvs(await fvsKey(workId), request);
    },
    // Lista de presença (Histograma 3.2, 03/12/2026): só para quem tem o histograma, como a célula dos dashboards, e
    // com as mesmas contas (`buildPresenceBlock`). Sem lista nenhuma no período, o bloco vem ausente.
    presence: async (workId: string, period: PresenceInput) => {
      guard(workId);
      if (!hasSectionAccess('histograma', { developer, modules })) return null;
      const source = await orUnavailable(() => loadPresenceRange(workId, period.start, period.end), PresenceDashboardUnavailableError);
      if (!source) return null;
      const block = buildPresenceBlock(source, { start: period.start, end: period.end, today });
      return { ...period, ...(block ? { block } : {}) };
    },
    // Controle de custos (aba 2.1, 19/12/2026): só para quem tem o módulo `custos` (admin tem tudo), como a rota
    // `/api/custos` e a célula dos dashboards; sem ele, `null` e a resposta diz que não está disponível, sem número
    // nenhum. A montagem é a da tela (`loadCostControl`). Sem a migração 0081 ou sem as tabelas da Linha de Balanço,
    // também `null`.
    costControl: memo(async (workId: string): Promise<CostRead | null> => {
      guard(workId);
      if (!hasSectionAccess('custos', { developer, modules })) return null;
      try {
        const view = await loadCostControl(workId, today);
        return { report: view.report, history: view.history, readAt: view.readAt, siengeLinked: view.siengeLinked };
      } catch (cause) {
        if (cause instanceof CostControlUnavailableError || cause instanceof LobUnavailableError) return null;
        throw cause;
      }
    }),
    // Diário de Obra (aba 3.4, 20/12/2026, `consultar_diario`): o que o lembrete das 10h e das 15h olha. Os diários de
    // hoje e dos 7 dias antes (a mesma leitura por intervalo dos dashboards), os responsáveis da obra (migração 0082),
    // a ligação com o Sienge e o calendário de dias úteis da aba 1.1, e numa leitura só os perfis de quem está marcado,
    // de quem gravou e de quem enviou (os nomes vão só para o texto, nunca para o log). Só para quem tem o Diário de
    // Obra, como a rota da aba; sem a 0059, `null`; sem a 0082, `responsibles: null` e o resto sai normal; sem o
    // calendário gravado (ou sem a 0056), segunda a sexta.
    daily: memo(async (workId: string): Promise<DailyRead | null> => {
      guard(workId);
      if (!hasSectionAccess('diario', { developer, modules })) return null;
      const [range, link, marks, calendar] = await Promise.all([
        orUnavailable(() => loadDailyRange(workId, addDays(today, -DAILY_REMINDER_LOOKBACK_DAYS), today), DailyReportUnavailableError),
        loadSiengeLink(workId),
        orUnavailable(() => loadDailyResponsibles(workId), DailyResponsiblesUnavailableError),
        loadLobCalendar(workId).catch(() => undefined),
      ]);
      if (!range) return null;
      const people = new Map(
        (
          await loadPeopleByIds([
            ...(marks ?? []).map(mark => mark.profileId),
            ...range.reports.flatMap(report => [report.updatedBy, report.sentBy ?? '']),
          ])
        ).map(person => [person.id, person]),
      );
      const nameOf = (id: string | null) => (id ? (people.get(id)?.name ?? '') : '');
      return {
        siengeLinked: link.buildingId !== null,
        responsibles: marks
          ? marks.flatMap(mark => {
              const person = people.get(mark.profileId);
              return person ? [{ name: person.name, block: dailyResponsibleBlock(person, workId) }] : [];
            })
          : null,
        ...(calendar ? { calendar } : {}),
        reports: range.reports.map(report => ({
          date: report.date,
          status: report.status,
          lastError: report.lastError,
          updatedAt: report.updatedAt,
          updatedByName: nameOf(report.updatedBy),
          sentAt: report.sentAt,
          sentByName: nameOf(report.sentBy),
          siengeId: report.siengeId,
        })),
      };
    }),
    supply: () => supplyOf(''),
    workSettings: async (workId: string) => {
      guard(workId);
      return settings(workId);
    },
    portfolio: async (selection: PeriodSelection, workIds: string[]) => {
      const ids = [...new Set(workIds.filter(id => allowed.has(id)))].sort();
      if (!ids.length) return 'Nenhuma obra para comparar.';
      const key = ids.join(',');
      const [planning, sources] = await Promise.all([
        planningOf(key),
        readPortfolioSources({ workIds: ids, actorId: profile.id, developer, modules }),
      ]);
      const works = planning.data.works.filter(work => ids.includes(work.id));
      // Quadros de 12/11/2026 (Linha de Balanço, restrições, histograma, produtividade, checklist): os blocos já
      // calculados para o intervalo do período, como `GET /api/dashboard/extras` entrega à página.
      const range = portfolioRange({ planning, works, selection, today });
      const extras = range
        ? await readDashboardExtras({
            workIds: ids,
            range,
            access: { developer, modules },
            // Reais do custo (01/12/2026): a mesma regra da rota e da visão Custos, nunca para o papel consulta.
            money: profile.role !== 'viewer',
            // A lista de presença (03/12/2026) entra no panorama como na página.
            includePresence: true,
            actorId: profile.id,
          }).catch(() => ({
            error: 'Não foi possível carregar os quadros de controles da obra.',
          }))
        : undefined;
      const data = composePortfolio({ planning, works, sources, ...(extras ? { extras } : {}), selection, today, developer, modules });
      return portfolioText(data);
    },
  };
}
