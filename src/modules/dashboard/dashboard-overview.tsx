'use client';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { FileDown, RefreshCw } from 'lucide-react';
import { TabHeader } from '@/modules/layout/tab-header';
import { useScreenPrint } from '@/modules/layout/context-menu';
import { LoadState, Missing } from '@/modules/planejamento/ui';
import { TourMark } from '@/modules/planejamento/wagon-actions';
import { FilterPicker } from '@/modules/curto-prazo/closing-filter';
import { planDurationText } from '@/domain/lob-agent-summary';
import { addDays } from '@/domain/validation';
import { periodSearchEntries, type PeriodSelection } from './period';
import { PeriodControl, ScaleButtons } from './period-picker';
import { formatDate, workPath } from '@/shared/format';
import { DASHBOARD_STYLE } from './styles';
import {
  companyKey,
  DASHBOARD_MODULES,
  dayMonth,
  floorKey,
  isWeekly,
  moduleInfo,
  periodName,
  plural,
  printDashboardPath,
  weekNumberOf,
  type DashboardModule,
  type KpiCard,
  type PanelState,
  type Segment,
} from './model';
import { PANEL_GROUPS, PANEL_MODULE, useDashboard, type DashboardPanels, type DashboardReady } from './use-dashboard-data';
import { LongTermPanel } from './panels/long-term';
import { WagonsPanel } from './panels/wagons';
import { MediumTermPanel } from './panels/medium-term';
import { ShortTermPanel } from './panels/short-term';
import { TerminalityPanel } from './panels/terminality';
import {
  blockDurations,
  coverageValue,
  dailyWithoutResponsible,
  idpCurrentText,
  idpView,
  periodIn,
  weightingText,
} from './extras/extras-summary';
import {
  BalancePanel,
  ChecklistPanel,
  CostPanel,
  DailyPanel,
  HeadcountPanel,
  ProductionPanel,
  RestrictionsPanel,
  SafetyPanel,
  type ExtrasPanelContext,
} from './extras/panels';
import { PresencePanel } from './extras/presence-panels';
import { CostControlPanel, costControlSubtitle } from './extras/cost-control-panel';
import { StockEntryModule } from './extras/stock-entry-panel';
import { SupplyModule, useSupplyPanel } from './panels/supply-panel';

/** Aba 0, Dashboard da obra (04/11/2026, modelo aprovado): os cinco níveis numa página, até a semana
 * analisada, só com os módulos que a pessoa pode abrir e que têm dado nesta obra. Filtros no topo (escala e
 * período, empreiteiro, pavimento, quadros), a frase e os cartões do resumo, um quadro por módulo com o link
 * para a aba de origem, e "Gerar PDF", que abre a impressão com os mesmos filtros. Nada aqui se edita.
 * Escalas de tempo (04/11/2026, segundo modelo aprovado): "Semana analisada" virou escala (semanal, mensal,
 * trimestral, anual, personalizado) e período; a escala semanal mostra o que a aba mostrava antes.
 * 12/11/2026 (modelo "Dashboards completos e resumo semanal"): onze quadros, na ordem do menu. Os seis novos
 * (Linha de Balanço e legalização, Quadro de Restrições, histograma, produtividade, segurança e checklist)
 * ficam em `extras/panels.tsx` e não seguem o recorte de empreiteiro nem de pavimento.
 * 01/12/2026 (premissa do usuário: todo dado que existe aparece): doze quadros, com o 3.4, Diário de Obra, e as
 * listas inteiras do histograma e da produtividade (5 itens e "Ver todas (N)"). No mesmo dia, pedido "prazo, custo,
 * qualidade e SST": o quadro Custo (orçamento e valor agregado da visão Custos da 1.1) e os quadros em grupos,
 * com um título por grupo (Prazo, Custo, Controles de obra, Qualidade, SST; `PANEL_GROUPS`).
 * 03/12/2026: o quadro da lista de presença (3.2, `PresencePanel` em `extras/presence-panels.tsx`) em Controles de
 * obra, logo depois do histograma, para quem tem o histograma.
 * 07/12/2026 (regra 15 da entrada de nota): o quadro 3.5 · Entradas de nota (`StockEntryModule`, em
 * `extras/stock-entry-panel.tsx`) em Controles de obra, logo depois do Diário de Obra, para quem tem o Estoque e só
 * com entrada registrada no período. Não é um `DashboardModule` (ver `use-dashboard-data.ts`): não entra em
 * "Quadros" nem em "Módulos sem dados".
 * 15/12/2026 (cronograma de suprimentos, regra 15): o quadro "Suprimentos da obra" (`SupplyModule`, em
 * `panels/supply-panel.tsx`) no fim do grupo Prazo, para quem tem o módulo Suprimentos ou o Longo prazo e só na obra
 * que está no cronograma; como as entradas de nota, fica fora de "Quadros" e de "Módulos sem dados". É o retrato de
 * hoje: não segue o período nem os filtros.
 * 19/12/2026: o quadro 2.1 · Controle de custos (`CostControlPanel`, em `extras/cost-control-panel.tsx`) abre o grupo
 * Custo, para quem tem o módulo `custos`; o link do quadro vai para a aba 2.1 da obra. */

export function Text({ segments }: { segments: Segment[] }) {
  return (
    <>
      {segments.map((segment, index) =>
        segment.strong ? <strong key={index}>{segment.text}</strong> : <span key={index}>{segment.text}</span>,
      )}
    </>
  );
}

const toneClass = (tone?: KpiCard['tone']) => (tone === 'good' ? 't-good' : tone === 'warn' ? 't-warn' : tone === 'bad' ? 't-bad' : '');

export function KpiCards({ kpis, paper = false }: { kpis: KpiCard[]; paper?: boolean }) {
  return (
    <>
      {kpis.map(kpi => (
        <div key={`${kpi.module}-${kpi.label}`} className={`${paper ? 'dsh-kpi' : 'dsh-stat'}${kpi.main ? ' main' : ''}`}>
          <div className="l">
            <span>{kpi.label}</span>
            <em title="Aba de origem">aba {moduleInfo(kpi.module).number}</em>
          </div>
          <div className={`v ${toneClass(kpi.tone)}`}>
            {kpi.value}
            {kpi.tag && <span className={`dsh-tag ${kpi.tag.tone}`}>{kpi.tag.text}</span>}
          </div>
          <div className="h">{kpi.hint}</div>
        </div>
      ))}
    </>
  );
}

const MODULE_OF = PANEL_MODULE;
/** O link "Abrir aba" que vai a uma visão da aba, e não à tela inicial dela (01/12/2026). */
const MODULE_VIEW: Partial<Record<DashboardModule, string>> = { custo: '?visao=custos' };

/** O que os quadros novos precisam saber do período e do recorte (que eles não seguem). */
export const extrasContext = (dash: Pick<DashboardReady, 'ref' | 'filters'>): ExtrasPanelContext => ({
  periodIn: periodIn(dash.ref),
  periodOf: dash.ref.period.of,
  end: dash.ref.weekEnd,
  filtered: !!dash.filters.companies || !!dash.filters.floors,
});

/** A linha abaixo do título de cada quadro: de onde vem o dado e em que estado está. */
function subtitleOf(key: keyof DashboardPanels, panels: DashboardPanels, dash: DashboardReady): string {
  const state = panels[key];
  if (state.status !== 'ready') return '';
  switch (key) {
    case 'longTerm': {
      const d = panels.longTerm.status === 'ready' ? panels.longTerm.data : undefined;
      if (!d) return '';
      const source =
        d.plannedSource === 'baseline'
          ? `linha de base ${d.baselineName ?? ''}${d.baselineDate ? ` (${formatDate(d.baselineDate)})` : ''}`
          : 'planejado pelo plano vivo, sem linha de base';
      const measured = d.measurementCount
        ? `medição nº ${d.measurementCount}${d.lastMeasurement ? ` em ${dayMonth(d.lastMeasurement)}` : ''}`
        : 'sem medição até a data';
      return `Planejador · ${source} · ${measured}`;
    }
    case 'wagons': {
      const d = panels.wagons.status === 'ready' ? panels.wagons.data : undefined;
      if (!d) return '';
      const sequences = d.sequences.map(s => `${s.name} · ${s.takt}`).join(' · ');
      return `${sequences ? `${sequences} · ` : ''}${plural(d.total, 'vagão', 'vagões')}${d.companyFiltered ? ' · recorte por empreiteiro' : ''}`;
    }
    case 'medium': {
      const d = panels.medium.status === 'ready' ? panels.medium.data : undefined;
      if (!d) return '';
      return `${d.plan.name} · ${plural(d.plan.taskCount, 'tarefa', 'tarefas')} · ${d.baseline ? `linha de base de ${dayMonth(d.baseline.frozenAt.slice(0, 10))}` : 'sem linha de base'}${d.companyFiltered ? ' · recorte por empreiteiro' : ''}`;
    }
    case 'short': {
      const d = panels.short.status === 'ready' ? panels.short.data : undefined;
      if (!d) return '';
      if (!isWeekly(dash.ref)) {
        const p = d.period.current;
        const weeks = p.closedWeeks
          ? `${plural(p.closedWeeks, 'semana apurada', 'semanas apuradas')} · ${plural(p.planned, 'compromisso', 'compromissos')}`
          : 'nenhuma semana apurada';
        const open = p.openWeeks ? ` · ${plural(p.openWeeks, 'semana em aberto', 'semanas em aberto')}` : '';
        const rank =
          d.whole.ranking && d.whole.position !== undefined && d.whole.ranked >= 2
            ? ` · ${d.whole.position}º de ${d.whole.ranked} obras no PPC geral`
            : '';
        return `${dash.period.label} · ${weeks}${open}${rank}${d.companyFiltered ? ' · recorte por empreiteiro' : ''}`;
      }
      const current = d.closing.current;
      const week = !current
        ? `Semana ${d.weekNumber} sem linhas`
        : `Semana ${d.weekNumber} ${current.pending > 0 ? 'em aberto' : 'apurada'} · ${plural(current.planned, 'compromisso', 'compromissos')}`;
      const position =
        d.whole.ranking && d.whole.position !== undefined && d.whole.ranked >= 2
          ? ` · ${d.whole.position}º de ${d.whole.ranked} obras no PPC geral`
          : '';
      return `${week}${position}${d.companyFiltered ? ' · recorte por empreiteiro' : ''}`;
    }
    case 'terminality': {
      const d = panels.terminality.status === 'ready' ? panels.terminality.data : undefined;
      if (!d) return '';
      return `${plural(d.total, 'pendência registrada', 'pendências registradas')} até ${dayMonth(dash.ref.weekEnd)} · ${d.open} abertas${d.filtered ? ' · com recorte' : ''}`;
    }
    case 'balance': {
      const d = panels.balance.status === 'ready' ? panels.balance.data : undefined;
      if (!d) return '';
      const idp = d.lob ? idpView(d.lob) : undefined;
      const parts = [
        // Sem linha de base manual não há IDP (22/12/2026, regra do usuário).
        idp
          ? `IDP ${idp.value} (${idp.label})`
          : d.lob
            ? d.lob.status === 'no-baseline'
              ? 'sem IDP (sem linha de base)'
              : 'sem IDP até a data'
            : '',
        // IDP sobre o previsto (12/12/2026): junto do IDP; vazio sem ele.
        d.lob ? idpCurrentText(d.lob) : '',
        // Duração do planejamento contra a linha de base (02/12/2026).
        d.lob ? planDurationText(blockDurations(d.lob)) : '',
        d.legalization
          ? `legalização: ${d.legalization.milestones.done} de ${plural(d.legalization.milestones.total, 'marco', 'marcos')}`
          : '',
      ].filter(Boolean);
      return `em ${dayMonth(dash.ref.weekEnd)} · ${parts.join(' · ')}`;
    }
    case 'cost': {
      const d = panels.cost.status === 'ready' ? panels.cost.data : undefined;
      if (!d) return '';
      const measurement =
        d.measurementNumber !== undefined
          ? `medição nº ${d.measurementNumber}${d.measurementDate ? ` em ${dayMonth(d.measurementDate)}` : ''}`
          : d.status === 'no-baseline'
            ? 'sem linha de base'
            : 'sem medição fechada até a data';
      return `Visão Custos · ${weightingText(d)} · ${measurement} · ${d.servicesWithCost} de ${plural(d.services, 'pacote', 'pacotes')} com custo · Sienge ${d.siengeLinked ? 'ligado' : 'não ligado'}`;
    }
    case 'costControl':
      return panels.costControl.status === 'ready' ? costControlSubtitle(panels.costControl.data) : '';
    case 'restrictions': {
      const d = panels.restrictions.status === 'ready' ? panels.restrictions.data : undefined;
      if (!d) return '';
      return `em ${dayMonth(d.asOf)} · ${plural(d.open, 'card em aberto', 'cards em aberto')} · ${plural(d.overdue, 'vencido', 'vencidos')}`;
    }
    case 'headcount': {
      const d = panels.headcount.status === 'ready' ? panels.headcount.data : undefined;
      if (!d) return '';
      return `${periodIn(dash.ref)} (${periodName(dash.ref)}) · ${plural(d.manDays, 'homem-dia', 'homens-dia')} · ${coverageValue(d.coverage)} dias úteis lançados`;
    }
    case 'presence': {
      const d = panels.presence.status === 'ready' ? panels.presence.data : undefined;
      if (!d) return '';
      return `${periodIn(dash.ref)} (${periodName(dash.ref)}) · ${plural(d.lists, 'lista copiada', 'listas copiadas')} · ${coverageValue(d.coverage)} dias úteis com lista · ${plural(d.blocked.length, 'pessoa trabalhou bloqueada', 'pessoas trabalharam bloqueadas')}`;
    }
    case 'production': {
      const d = panels.production.status === 'ready' ? panels.production.data : undefined;
      if (!d) return '';
      return `${periodIn(dash.ref)} (${periodName(dash.ref)}) · ${plural(d.entries, 'lançamento', 'lançamentos')} · ${coverageValue(d.coverage)} dias úteis lançados`;
    }
    case 'daily': {
      const d = panels.daily.status === 'ready' ? panels.daily.data : undefined;
      if (!d) return '';
      // Desde 20/12/2026, o aviso da obra ligada ao Sienge em que ninguém recebe o lembrete do diário.
      return `${periodIn(dash.ref)} (${periodName(dash.ref)}) · ${plural(d.reports, 'diário', 'diários')} · ${d.sent} enviados ao Sienge · ${coverageValue(d.coverage)} dias úteis com diário${dailyWithoutResponsible(d.responsibles) ? ' · sem responsável pelo lembrete' : ''}`;
    }
    case 'safety': {
      const d = panels.safety.status === 'ready' ? panels.safety.data : undefined;
      if (!d) return '';
      return `${periodIn(dash.ref)} (${periodName(dash.ref)}) · ${plural(d.opened, 'apontamento feito', 'apontamentos feitos')} · ${d.open} em aberto em ${dayMonth(dash.ref.weekEnd)}`;
    }
    case 'checklist': {
      const d = panels.checklist.status === 'ready' ? panels.checklist.data : undefined;
      if (!d) return '';
      return `${plural(d.equipment, 'equipamento ativo', 'equipamentos ativos')} · vencidos de hoje · inspeções ${periodIn(dash.ref)}`;
    }
  }
}

function panelBody(key: keyof DashboardPanels, panels: DashboardPanels, workId: string, ctx: ExtrasPanelContext): ReactNode {
  switch (key) {
    case 'balance':
      return panels.balance.status === 'ready' ? <BalancePanel data={panels.balance.data} variant="screen" ctx={ctx} /> : null;
    case 'cost':
      return panels.cost.status === 'ready' ? <CostPanel data={panels.cost.data} variant="screen" ctx={ctx} /> : null;
    case 'costControl':
      return panels.costControl.status === 'ready' ? (
        <CostControlPanel data={panels.costControl.data} variant="screen" ctx={ctx} workId={workId} />
      ) : null;
    case 'restrictions':
      return panels.restrictions.status === 'ready' ? (
        <RestrictionsPanel data={panels.restrictions.data} variant="screen" ctx={ctx} />
      ) : null;
    case 'headcount':
      return panels.headcount.status === 'ready' ? <HeadcountPanel data={panels.headcount.data} variant="screen" ctx={ctx} /> : null;
    case 'presence':
      return panels.presence.status === 'ready' ? <PresencePanel data={panels.presence.data} variant="screen" ctx={ctx} /> : null;
    case 'production':
      return panels.production.status === 'ready' ? <ProductionPanel data={panels.production.data} variant="screen" ctx={ctx} /> : null;
    case 'daily':
      return panels.daily.status === 'ready' ? <DailyPanel data={panels.daily.data} variant="screen" ctx={ctx} /> : null;
    case 'safety':
      return panels.safety.status === 'ready' ? <SafetyPanel data={panels.safety.data} variant="screen" ctx={ctx} /> : null;
    case 'checklist':
      return panels.checklist.status === 'ready' ? (
        <ChecklistPanel data={panels.checklist.data} variant="screen" ctx={ctx} workId={workId} />
      ) : null;
    case 'longTerm':
      return panels.longTerm.status === 'ready' ? <LongTermPanel data={panels.longTerm.data} variant="screen" workId={workId} /> : null;
    case 'wagons':
      return panels.wagons.status === 'ready' ? <WagonsPanel data={panels.wagons.data} variant="screen" workId={workId} /> : null;
    case 'medium':
      return panels.medium.status === 'ready' ? <MediumTermPanel data={panels.medium.data} variant="screen" workId={workId} /> : null;
    case 'short':
      return panels.short.status === 'ready' ? <ShortTermPanel data={panels.short.data} variant="screen" workId={workId} /> : null;
    case 'terminality':
      return panels.terminality.status === 'ready' ? (
        <TerminalityPanel data={panels.terminality.data} variant="screen" workId={workId} />
      ) : null;
  }
}

function ModuleCard({
  module,
  subtitle,
  state,
  first,
  workId,
  children,
}: {
  module: DashboardModule;
  subtitle: string;
  state: PanelState<unknown>;
  first: boolean;
  workId: string;
  children: ReactNode;
}) {
  const info = moduleInfo(module);
  return (
    <section className="dsh-mod" aria-labelledby={`dash-${module}`}>
      <div className="dsh-mod-h">
        {/* h3 desde 01/12/2026: o h2 é o título do grupo (Prazo, Custo, Controles de obra, Qualidade, SST). */}
        <h3 id={`dash-${module}`}>
          <span className="n" aria-hidden>
            {info.number}
          </span>
          {info.label}
          {subtitle && <span className="sub">{subtitle}</span>}
        </h3>
        {/* O tour marca só o primeiro quadro; `TourMark` escreve o alvo literal que o teste dos tours procura. */}
        <TourMark tourId="dash-abrir-aba" when={first}>
          <Link href={`${workPath(workId, info.path)}${MODULE_VIEW[module] ?? ''}`}>Abrir aba {info.number} →</Link>
        </TourMark>
      </div>
      {state.status === 'loading' && (
        <div className="dsh-mod-b unavailable" role="status">
          Carregando…
        </div>
      )}
      {state.status === 'error' && (
        <div className="dsh-mod-b unavailable" role="alert">
          Quadro indisponível no momento: {state.message}
        </div>
      )}
      {state.status === 'ready' && children}
    </section>
  );
}

const HELP = (
  <>
    <p>
      <strong>Uma página, no período escolhido.</strong> A escala pode ser semanal, mensal, trimestral, anual ou um intervalo de datas, e o
      período é sempre feito de semanas inteiras (a semana conta no mês da sua segunda-feira). Cada quadro conta só até o sábado da última
      semana do período e nada depois: uma pendência resolvida depois conta como aberta, uma medição posterior não entra. É o que deixa o
      PDF de um período antigo sair igual quando for gerado de novo.
    </p>
    <p>
      <strong>No período e no sábado final.</strong> PPC, causas, pendências abertas e resolvidas e o avanço físico do período somam o que
      aconteceu dentro dele (o PPC soma as linhas das semanas apuradas, não faz média). Status dos vagões, restrições vencidas, tarefas
      atrasadas e pendências em aberto são o retrato do sábado final. Nos quadros de 12/11/2026 vale a mesma regra: efetivo, produtividade,
      diários, apontamentos de segurança, cards concluídos e inspeções de checklist somam o período; cards em aberto e vencidos, IDP e
      legalização são o retrato da data. Os checklists vencidos são sempre os de hoje.
    </p>
    <p>
      <strong>Só o que existe nesta obra.</strong> Aparecem os módulos que você pode abrir e que têm dado na obra; os demais não ocupam
      espaço, e a linha abaixo dos filtros diz quais ficaram de fora.
    </p>
    <p>
      <strong>Filtros.</strong> Empreiteiro vale no curto prazo (coluna Empresa), na terminalidade (Responsável terceiro), no médio prazo e
      nos vagões (empresa da equipe). Pavimento vale na terminalidade e no longo prazo. O ranking das obras e o avanço físico consideram
      sempre a obra inteira, e os quadros da Linha de Balanço e legalização, do Quadro de Restrições, do histograma, da produtividade, do
      Diário de Obra, da segurança, do checklist e do Custo também: eles não seguem o recorte.
    </p>
    <p>
      <strong>Dias lançados.</strong> No histograma e na produtividade, "dias lançados" compara os dias úteis com lançamento com os dias
      úteis do período até ontem (segunda a sexta, sem feriado nacional): 90% ou mais em verde, de 70% a 89% em âmbar, abaixo em vermelho.
      No Diário de Obra, "dias com diário" segue a mesma conta e as mesmas cores.
    </p>
    <p>
      <strong>Grupos e custo.</strong> Os quadros aparecem em cinco grupos: Prazo (longo prazo, Linha de Balanço, vagões, médio e curto
      prazo, Quadro de Restrições), Custo, Controles de obra (histograma, produtividade, Diário de Obra), Qualidade (terminalidade) e SST
      (segurança e checklist). O Custo mostra o orçamento apropriado nos pacotes da visão Custos da aba 1.1 e o valor agregado na última
      medição fechada até o sábado final; quem tem o papel Consulta vê só os percentuais e as contagens, sem reais, como na própria visão.
    </p>
    <p>
      <strong>Todos os dados.</strong> O histograma mostra todas as empresas e funções do período, a produtividade todos os serviços
      medidos, empreiteiros e serviços a medir, e o Diário de Obra todas as ocorrências e equipamentos. Na tela cada lista mostra as 5
      primeiras linhas e &quot;Ver todas&quot; abre o resto; no PDF elas saem inteiras, nas folhas &quot;Listas completas&quot;.
    </p>
    <p>
      <strong>Lista de presença.</strong> Para quem tem o histograma, o quadro 3.2 · Lista de presença conta as listas copiadas para o grupo
      no período (vale a última cópia de cada lista; rascunho nunca copiado fica de fora), os dias úteis sem lista, os presentes por dia (a
      lista da manhã ou, sem ela, a da tarde), as marcas ✅ ⭕ ❌ 🟡 por dia e por empresa (❌ inclui quem não tem cadastro), quem trabalhou
      bloqueado, as marcas trocadas à mão pelo almoxarife com o motivo, as listas vistas no grupo do WhatsApp (com ou sem código e as
      pessoas a conferir) e os e-mails à SST. No PDF ela tem folha própria e as tabelas saem inteiras.
    </p>
    <p>
      <strong>Entradas de nota.</strong> Para quem tem o Estoque, o quadro 3.5 · Entradas de nota mostra as notas bipadas na aba 3.5 e
      registradas no período: lançadas no Sienge (com o valor), divergentes (o confronto com o pedido não bateu e o Suprimentos foi avisado;
      a mesma nota avisada de novo conta uma vez), falhas no lançamento e recusadas pelo Sienge, excluídas (a nota de compra excluída no
      Sienge e a exclusão conferida; não contam como lançadas) e os dias da emissão da nota ao registro da entrada (média e máximo das
      lançadas). Mostra também as divergências por fornecedor e todas as entradas do período: a excluída diz quando, por quem e o motivo, e
      a lançada em que o Sienge deixou insumo fora do estoque diz quais. Só aparece quando houve entrada no período.
    </p>
    <p>
      <strong>Suprimentos da obra.</strong> Para quem tem o módulo Suprimentos ou o Longo prazo, no fim do grupo Prazo, o quadro do
      cronograma de suprimentos da obra: as contratações de material e equipamento por situação (atrasadas, a começar em até 30 dias,
      próximos 90 dias, programadas, em andamento, contratadas e sem data), as próximas contratações com o começar até, a necessidade em
      obra e a etapa registrada, e quantas atividades do macrofluxo padrão faltam na Linha de Balanço. É o retrato de hoje, com a mesma
      conta da aba Suprimentos do Dashboard geral, e não segue o período nem os filtros. Só aparece quando a obra está no cronograma (algum
      serviço da Linha de Balanço ligado ao macrofluxo padrão).
    </p>
    <p>
      <strong>Nada se edita aqui.</strong> Os números saem das abas de origem; "Abrir aba" leva até elas. "Gerar PDF" imprime a página com
      os filtros de agora, uma folha de resumo e uma por módulo.
    </p>
  </>
);

/** `initial` vem da URL (`escala`, `periodo`, `de`, `ate`, `agrupar` ou o antigo `semana`): o Dashboard geral
 * abre a aba 0 no mesmo período, e o link copiado reproduz a visão. */
export function DashboardOverview({
  workId,
  initial,
  initialCompanies,
}: {
  workId: string;
  initial?: PeriodSelection;
  /** Recorte de empreiteiro vindo do Dashboard geral (`empreiteiro=`); comparado sem acento nem caixa. */
  initialCompanies?: ReadonlySet<string>;
}) {
  const [selection, setSelection] = useState<PeriodSelection | undefined>(initial);
  const [companies, setCompanies] = useState<Set<string> | undefined>(initialCompanies && new Set(initialCompanies));
  // O seletor guarda os nomes como aparecem; o filtro compara pela chave normalizada.
  const [floorNames, setFloorNames] = useState<Set<string>>();
  const [modulesChosen, setModulesChosen] = useState<Set<DashboardModule>>();
  const dash = useDashboard({
    workId,
    selection,
    companies,
    floors: floorNames && new Set([...floorNames].map(floorKey)),
    modules: modulesChosen,
  });
  const supply = useSupplyPanel(workId);
  // Menu do botão direito (22/12/2026): "Gerar PDF do dashboard" no lugar da impressão do navegador, com o
  // mesmo recorte do botão. Antes dos retornos abaixo, porque é gancho; sem dados, vale a impressão comum.
  const printFilters = dash.status === 'ready' ? dash.filters : null;
  useScreenPrint(
    printFilters
      ? {
          label: 'Gerar PDF do dashboard',
          run: () => window.open(printDashboardPath(workId, printFilters), '_blank', 'noopener'),
        }
      : null,
  );

  if (dash.status === 'loading') return <LoadState />;
  if (dash.status === 'error') return <LoadState error />;
  if (dash.status === 'missing') return <Missing label="Obra não encontrada" />;

  const { ref, panels, summary, access } = dash;
  const choosePeriod = (next: PeriodSelection) => {
    setSelection(next);
    // A URL acompanha a escolha (sem recarregar a página), para o link e o "voltar" do PDF reproduzirem a visão.
    const query = new URLSearchParams(periodSearchEntries(next)).toString();
    window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
  };
  const filtering = !!companies || !!floorNames || !!modulesChosen;
  const available = DASHBOARD_MODULES.filter(m => access[m.id]);
  const toggleModule = (id: DashboardModule) => {
    const current = new Set(modulesChosen ?? available.map(m => m.id));
    if (current.has(id)) current.delete(id);
    else current.add(id);
    // Todos marcados = sem recorte; nenhum marcado não é permitido (ficaria uma página vazia).
    if (!current.size) return;
    setModulesChosen(current.size === available.length ? undefined : current);
  };
  const generate = () => window.open(printDashboardPath(workId, dash.filters), '_blank', 'noopener');
  const missing = [...dash.noData.map(m => moduleInfo(m).label.toLowerCase())];
  const hiddenByChoice = modulesChosen ? available.filter(m => !modulesChosen.has(m.id)).map(m => m.label.toLowerCase()) : [];
  const visible = (key: keyof DashboardPanels) => {
    const id = MODULE_OF[key];
    return access[id] && (!modulesChosen || modulesChosen.has(id)) && panels[key].status !== 'absent';
  };
  // As entradas de nota (07/12/2026) entram no grupo do Diário de Obra, logo depois dele.
  const stockVisible = dash.stockEntries.status !== 'absent';
  // Suprimentos da obra (15/12/2026) no fim do grupo Prazo, depois do Quadro de Restrições.
  const supplyVisible = supply.status !== 'absent';
  // Os grupos com algum quadro na tela; grupo sem quadro não mostra o título.
  const groups = PANEL_GROUPS.map(group => ({
    label: group.label,
    keys: group.keys.filter(visible),
    stock: stockVisible && group.keys.includes('daily'),
    supply: supplyVisible && group.keys.includes('restrictions'),
  })).filter(group => group.keys.length || group.stock || group.supply);
  const shownKeys = groups.flatMap(group => group.keys);

  return (
    <div className="dsh">
      <style>{DASHBOARD_STYLE}</style>
      <TabHeader
        workId={workId}
        section="dashboard"
        description="Prazo, controles de obra e segurança numa página, no período escolhido: só os módulos liberados e com dados nesta obra."
        helpTitle="Como funciona: dashboard da obra"
        help={HELP}
      >
        <button type="button" className="button" data-tour="dash-pdf" onClick={generate}>
          <FileDown size={16} aria-hidden />
          Gerar PDF
        </button>
      </TabHeader>

      <div
        data-tour="dash-filtros"
        role="group"
        aria-label="Filtros do dashboard"
        className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-semibold text-slate-600"
      >
        <span className="flex flex-wrap items-center gap-2">
          Escala
          <span data-tour="dash-escala" className="inline-flex">
            <ScaleButtons period={dash.period} onChange={choosePeriod} />
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          Período
          <span data-tour="dash-periodo" className="inline-flex">
            <PeriodControl
              period={dash.period}
              context={dash.periodContext}
              onChange={choosePeriod}
              idPrefix="aba0-periodo"
              // Na escala semanal a lista numera as semanas como a planilha, como o antigo "Semana analisada".
              optionLabel={
                dash.period.scale === 'semana'
                  ? option =>
                      `${weekNumberOf(ref, option.key)} · ${dayMonth(option.key)} a ${dayMonth(addDays(option.key, 5))}${option.current ? ' (atual)' : ''}`
                  : undefined
              }
            />
          </span>
        </span>
        <span data-tour="dash-empreiteiro" className="inline-flex">
          <FilterPicker
            label="Empreiteiro"
            values={dash.companyOptions}
            // O nome vindo do Dashboard geral pode ter outra grafia: acende a opção equivalente.
            selected={
              companies &&
              new Set(dash.companyOptions.filter(o => [...companies].some(c => companyKey(c) === companyKey(o.value))).map(o => o.value))
            }
            onChange={setCompanies}
          />
        </span>
        <span data-tour="dash-pavimento" className="inline-flex">
          <FilterPicker label="Pavimento" values={dash.floorOptions} selected={floorNames} onChange={setFloorNames} />
        </span>
        <span data-tour="dash-quadros" role="group" aria-label="Quadros" className="inline-flex flex-wrap items-center gap-1">
          <span className="text-slate-500">Quadros</span>
          {available.map(m => {
            const on = !modulesChosen || modulesChosen.has(m.id);
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={on}
                onClick={() => toggleModule(m.id)}
                className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs font-semibold transition-colors ${
                  on ? 'border-primary-ring bg-primary-soft text-primary-ink' : 'border-slate-200 bg-white text-slate-400 line-through'
                }`}
              >
                <span className="tabular-nums">{m.number}</span>
                {m.label}
              </button>
            );
          })}
        </span>
        {filtering && (
          <button
            type="button"
            className="text-link text-xs"
            onClick={() => {
              setCompanies(undefined);
              setFloorNames(undefined);
              setModulesChosen(undefined);
            }}
          >
            Limpar
          </button>
        )}
      </div>
      <p data-tour="dash-escopo" className="mb-4 text-xs text-slate-500">
        {!isWeekly(ref) && (
          <>
            Período: <b className="font-semibold text-slate-700">{dash.period.label}</b>
            {dash.period.weeks.length > 1
              ? ` (semanas ${weekNumberOf(ref, dash.period.weeks[0])} a ${weekNumberOf(ref, dash.period.lastWeek)})`
              : ` (semana ${weekNumberOf(ref, dash.period.lastWeek)})`}
            {dash.period.partial && ' · parcial'} ·{' '}
          </>
        )}
        Dados até <b className="font-semibold text-slate-700">sáb {formatDate(ref.weekEnd)}</b> · semana atual:{' '}
        {weekNumberOf(ref, ref.currentWeek)}
        {!dash.settingsReady && ' · numeração provisória'} · Módulos sem dados nesta obra:{' '}
        <b className="font-semibold text-slate-700">{missing.length ? missing.join(', ') : 'nenhum'}</b>
        {hiddenByChoice.length > 0 && ` · fora por escolha: ${hiddenByChoice.join(', ')}`}
        {dash.unavailable.length > 0 && ` · indisponível: ${dash.unavailable.map(m => moduleInfo(m).label.toLowerCase()).join(', ')}`}
        {dash.loading.length > 0 && ` · carregando: ${dash.loading.map(m => moduleInfo(m).label.toLowerCase()).join(', ')}`}
        {(companies || floorNames) && (
          <>
            {' '}
            · Recorte: {companies ? `${plural(companies.size, 'empreiteiro', 'empreiteiros')}` : ''}
            {companies && floorNames ? ' e ' : ''}
            {floorNames ? `${plural(floorNames.size, 'pavimento', 'pavimentos')}` : ''}
          </>
        )}
      </p>

      <p data-tour="dash-resumo" className="dsh-summary">
        <Text segments={summary.sentence} />
      </p>
      {summary.kpis.length > 0 && (
        <div data-tour="dash-cartoes" className="dsh-kpis">
          <KpiCards kpis={summary.kpis} />
        </div>
      )}

      <div className="dsh-mods">
        {groups.map(group => [
          <h2 key={`grupo-${group.label}`} className="dsh-group">
            {group.label}
          </h2>,
          ...group.keys.map(key => {
            const first = key === shownKeys[0];
            const card = (
              <ModuleCard
                key={key}
                module={MODULE_OF[key]}
                subtitle={subtitleOf(key, panels, dash)}
                state={panels[key]}
                first={first}
                workId={workId}
              >
                {panelBody(key, panels, workId, extrasContext(dash))}
              </ModuleCard>
            );
            // O primeiro quadro é o alvo do tour; o envoltório só existe nele.
            return first ? (
              <div key={key} data-tour="dash-quadro">
                {card}
              </div>
            ) : (
              card
            );
          }),
          group.supply ? <SupplyModule key="suprimentos" workId={workId} state={supply} ctx={extrasContext(dash)} /> : null,
          group.stock ? (
            <StockEntryModule key="entradas-de-nota" workId={workId} state={dash.stockEntries} ctx={extrasContext(dash)} />
          ) : null,
        ])}
        {!shownKeys.length && !stockVisible && !supplyVisible && (
          <div className="panel p-6 text-sm text-slate-500">
            Nenhum quadro para mostrar:{' '}
            {available.length ? 'os módulos que você pode abrir ainda não têm dados nesta obra.' : 'nenhum módulo liberado para você.'}
          </div>
        )}
      </div>
      <p data-tour="dash-rodape" className="dsh-foot-note">
        Ranking das obras, avanço físico e os quadros 1.1 (Linha de Balanço e legalização, Custo), 1.4, 3.2, 3.3, 3.4, 3.5, 4.1 e 4.2
        consideram sempre a obra inteira; o recorte por empreiteiro e pavimento vale nos demais quadros. Suprimentos da obra é o retrato de
        hoje, fora do período. Nada aqui se edita: os links levam à aba de origem.{' '}
        {dash.unavailable.length > 0 && (
          <button type="button" className="text-link inline-flex items-center gap-1" onClick={() => window.location.reload()}>
            <RefreshCw size={12} aria-hidden /> Recarregar a página
          </button>
        )}
      </p>
    </div>
  );
}
