'use client';
import Link from 'next/link';
import { useMemo, type ReactNode } from 'react';
import { ArrowRight, BarChart3, Building2, CircleAlert, CircleCheck, TriangleAlert } from 'lucide-react';
import { WorkActions } from '@/modules/planejamento/planning-actions';
import { useDeveloper, usePlanning, usePlanningBase } from '@/modules/planejamento/planning-provider';
import { canComparePortfolio } from '@/modules/layout/work-nav';
import { Empty, LoadState } from '@/modules/planejamento/ui';
import type { Planning } from '@/application/use-cases/get-planning';
import { formatDate, workPath } from '@/shared/format';
import type { Activity, Team, WeeklyCommitment } from '@/domain/entities';
import { actsAsManager, ppcSeries, weightedProgress, type WeekPpc } from '@/domain/rules';
import { ppcLines } from '@/domain/ppc-scope';

type Tone = 'default' | 'success' | 'warning' | 'danger';

/* A cor nunca anda sozinha: cada tom tem o texto que o nomeia, para quem não distingue cores e
 * para quem lê a tela em preto e branco numa impressão de reunião. */
const TEXT: Record<Tone, string> = { default: 'text-primary-ink', success: 'text-success', warning: 'text-warning', danger: 'text-danger' };
const BAR: Record<Tone, string> = {
  default: 'from-brand-600 to-brand-300',
  success: 'from-success to-emerald-400',
  warning: 'from-warning to-amber-400',
  danger: 'from-danger to-rose-400',
};
const BORDER: Record<Tone, string> = {
  default: 'border-slate-200',
  success: 'border-success-ring',
  warning: 'border-warning-ring',
  danger: 'border-danger-ring',
};
const PILL: Record<Tone, string> = {
  default: 'border-primary-ring bg-primary-soft text-primary-ink',
  success: 'border-success-ring bg-success-soft text-success',
  warning: 'border-warning-ring bg-warning-soft text-warning',
  danger: 'border-danger-ring bg-danger-soft text-danger',
};
const LABEL: Record<Tone, string> = { default: 'Sem apuração', success: 'Em dia', warning: 'Atenção', danger: 'Crítico' };
const ICON: Record<Tone, typeof Building2> = { default: Building2, success: CircleCheck, warning: TriangleAlert, danger: CircleAlert };
const RANK: Record<Tone, number> = { default: 0, success: 1, warning: 2, danger: 3 };

/** Faixas do PPC na leitura do cartão: de 80% para cima o Last Planner considera o comprometimento
 * confiável; abaixo de 60% a semana foi mais promessa do que entrega. */
const ppcTone = (percent: number): Tone => (percent >= 80 ? 'success' : percent >= 60 ? 'warning' : 'danger');

/** O pior estado entre os indicadores manda na cor da barra e do selo do cartão: uma obra com PPC
 * bom e uma restrição vencida está vermelha, porque é a restrição que vai parar a frente. */
const worst = (tones: Tone[]): Tone => tones.reduce((acc, tone) => (RANK[tone] > RANK[acc] ? tone : acc), 'default');

/** `loading`: a carga completa do planejamento ainda não chegou e o número não é conhecido. No lugar do valor e
 * do estado entram duas barras pulsando, na mesma altura das duas linhas: nunca um zero ou um traço, que se
 * leriam como dado da obra. */
function Indicator({
  label,
  value,
  state,
  tone,
  loading = false,
}: {
  label: string;
  value: ReactNode;
  state: string;
  tone: Tone;
  loading?: boolean;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      {loading ? (
        <dd className="mt-0.5" aria-busy="true" aria-label="Carregando">
          <span aria-hidden className="block text-lg leading-tight">
            <span className="skeleton inline-block h-4 w-9 align-middle" />
          </span>
          <span aria-hidden className="block text-xs">
            <span className="skeleton inline-block h-2.5 w-16 max-w-full align-middle" />
          </span>
        </dd>
      ) : (
        <dd className="mt-0.5">
          <span className={`block text-lg font-bold leading-tight tabular-nums ${TEXT[tone]}`}>{value}</span>
          <span className={`block truncate text-xs ${tone === 'default' ? 'text-slate-400' : TEXT[tone]}`}>{state}</span>
        </dd>
      )}
    </div>
  );
}

/** Os indicadores do cartão de uma obra. */
type WorkHealth = {
  /** A última semana apurada do PPC; ausente = sem semana apurada. */
  closed?: WeekPpc;
  overdueRestrictions: number;
  overdueWagons: number;
  /** Vagões em produção e o progresso ponderado das atividades deles. */
  inProduction: number;
  progress: number;
};

/** Os indicadores de todas as obras, com uma passada por coleção (22/12/2026). Antes, cada cartão filtrava os
 * compromissos, as restrições e as atividades de todas as obras, a cada desenho da lista; agora o agrupamento por
 * obra é feito uma vez por carga do planejamento (`useMemo`). As contas são as mesmas de antes, e as linhas de cada
 * obra ficam na ordem em que vêm do planejamento. Exportada para poder ser conferida em teste. */
export function worksHealth(planning: Planning): Map<string, WorkHealth> {
  const { data, today } = planning;
  type Group = {
    commitments: WeeklyCommitment[];
    teams: Team[];
    producing: Activity[];
    overdueRestrictions: number;
    overdueWagons: number;
    inProduction: number;
  };
  const groups = new Map<string, Group>(
    data.works.map(work => [
      work.id,
      { commitments: [], teams: [], producing: [], overdueRestrictions: 0, overdueWagons: 0, inProduction: 0 },
    ]),
  );
  const workOfSequence = new Map(data.sequences.map(sequence => [sequence.id, sequence.workId]));
  const groupOfWagon = new Map<string, Group>();
  const producingIds = new Set<string>();
  for (const wagon of planning.wagons) {
    const group = groups.get(workOfSequence.get(wagon.sequenceId) ?? '');
    if (!group) continue;
    groupOfWagon.set(wagon.id, group);
    // Takt vencido é atraso, não bloqueio: pesa como atenção, igual ao painel de vagões.
    if (wagon.overdue) group.overdueWagons += 1;
    // O progresso ponderado só das frentes em produção: o que está sendo executado agora.
    if (wagon.status === 'in_production') {
      group.inProduction += 1;
      producingIds.add(wagon.id);
    }
  }
  for (const commitment of data.commitments) groups.get(commitment.workId)?.commitments.push(commitment);
  for (const team of data.teams) groups.get(team.workId)?.teams.push(team);
  // Restrição aberta com prazo vencido é a que já está segurando uma frente.
  for (const restriction of data.restrictions) {
    if (restriction.status !== 'open' || !(restriction.dueDate < today)) continue;
    const group = groupOfWagon.get(restriction.wagonId);
    if (group) group.overdueRestrictions += 1;
  }
  for (const activity of data.activities)
    if (producingIds.has(activity.wagonId)) groupOfWagon.get(activity.wagonId)?.producing.push(activity);
  const health = new Map<string, WorkHealth>();
  for (const [workId, group] of groups) {
    // PPC da última semana apurada: a última da série em que nenhum compromisso ficou sem
    // Sim/Não. A semana corrente, ainda aberta, diria "50%" só porque metade foi registrada.
    // A ATR ENG (equipes de escritório) fica fora do PPC (12/12/2026, `ppcLines`).
    const series = ppcSeries(ppcLines(group.commitments, group.teams));
    health.set(workId, {
      closed: [...series].reverse().find(week => week.pending === 0),
      overdueRestrictions: group.overdueRestrictions,
      overdueWagons: group.overdueWagons,
      inProduction: group.inProduction,
      progress: group.inProduction ? weightedProgress(group.producing) : 0,
    });
  }
  return health;
}

export function WorksOverview() {
  // A lista sai pela base (obras e usuários, `usePlanningBase`, 22/12/2026): os cartões aparecem sem esperar a
  // carga completa do planejamento, e os indicadores de cada um, que dependem dela (compromissos, restrições,
  // vagões e atividades), ficam em carregamento até ela chegar.
  const context = usePlanningBase();
  const full = usePlanning();
  const developer = useDeveloper();
  // Planejamento por obra (23/12/2026): dentro de uma obra o planejamento em memória traz só as coleções
  // pesadas dela. Os indicadores comparam todas as obras, então só são calculados com a carga completa
  // (`scope === 'all'`); com qualquer outra coisa em memória (quem acabou de sair de uma obra), os cartões
  // ficam no carregamento de sempre e nunca mostram a conta de uma obra só como se fosse a da carteira.
  // Quem pede a completa é o provedor, pelo endereço desta tela (`planningNeedOf`).
  const complete = full.state === 'ready' && full.scope === 'all' ? full.planning : undefined;
  const health = useMemo(() => (complete ? worksHealth(complete) : undefined), [complete]);
  // Abrir uma obra cai no dashboard (aba 0, 04/11/2026), que mostra só os módulos que a pessoa pode abrir.
  const landing = 'dashboard';
  // A carga completa falhou sem nunca ter chegado: o mesmo aviso de antes, com o "Tentar de novo", em vez dos
  // cartões com indicadores que não viriam.
  if (full.state === 'error') return <LoadState error />;
  if (context.state !== 'ready') return <LoadState />;
  const { data } = context.planning;
  const actor = data.users.find(u => u.id === context.actorId);
  const works = data.works.filter(w => actor?.workIds.includes(w.id));
  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="eyebrow">Planejamento de produção</p>
          <h1 className="page-title">Obras</h1>
          <p className="mt-1 text-sm text-slate-500">
            Cada cartão mostra a saúde da obra: PPC da última semana, restrições vencidas e vagões com takt estourado.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Dashboard geral (04/11/2026): as obras comparadas no período escolhido, para quem tem duas ou mais. */}
          {canComparePortfolio(works.length, actor?.role, developer) && (
            <Link href="/dashboard" data-tour="obras-comparar" className="button-secondary">
              <BarChart3 size={16} aria-hidden />
              Comparar obras
            </Link>
          )}
          {/* `WorkActions` traz um `mt-6` próprio, feito para a posição antiga; aqui o botão fica ao lado do título. */}
          {actsAsManager(actor?.role) && (
            <div data-tour="obras-actions" className="[&>div]:mt-0">
              <WorkActions />
            </div>
          )}
        </div>
      </header>
      {works.length === 0 ? (
        <div data-tour="obras-empty" className="panel mt-6 p-6">
          <Empty>Você ainda não tem acesso a nenhuma obra. Peça a um administrador para liberar em Configurações.</Empty>
        </div>
      ) : (
        // As marcas do tour dentro do cartão se repetem em todos; o tour destaca a do primeiro.
        <div data-tour="obras-grid" aria-busy={!health} className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {works.map(work => {
            // Sem `item`, a carga completa ainda não chegou: o cartão fica neutro e os indicadores, em carregamento.
            const item = health?.get(work.id);
            const closed = item?.closed;
            const ppcState: Tone = closed ? ppcTone(closed.percent) : 'default';
            const overdueRestrictions = item?.overdueRestrictions ?? 0;
            const restrictionState: Tone = overdueRestrictions > 0 ? 'danger' : 'success';
            const overdueWagons = item?.overdueWagons ?? 0;
            const wagonState: Tone = overdueWagons > 0 ? 'warning' : 'success';
            const inProduction = item?.inProduction ?? 0;
            const progress = item?.progress ?? 0;

            const tone = item ? worst([ppcState, restrictionState, wagonState]) : 'default';
            const Icon = ICON[tone];
            return (
              <Link
                href={workPath(work.id, landing)}
                key={work.id}
                className={`card-accent group transition-[box-shadow,transform,border-color] hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-card-hover ${BORDER[tone]}`}
              >
                <div className={`card-accent-bar ${BAR[tone]}`} />
                <div className="flex items-start justify-between gap-3 p-5">
                  <span
                    aria-hidden
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-brand-100"
                  >
                    <Building2 size={19} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="eyebrow">{work.code}</p>
                    <h2 className="mt-1 text-base font-bold leading-snug text-slate-900">{work.name}</h2>
                  </div>
                  {item ? (
                    <span
                      data-tour="obras-card-status"
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${PILL[tone]}`}
                    >
                      <Icon size={13} aria-hidden />
                      {LABEL[tone]}
                    </span>
                  ) : (
                    // O selo ainda não é conhecido: "Sem apuração" aqui se leria como resultado da obra.
                    <span data-tour="obras-card-status" aria-hidden className="skeleton h-[26px] w-20 shrink-0 rounded-full" />
                  )}
                </div>
                <dl
                  data-tour="obras-card-indicators"
                  className="mx-5 grid grid-cols-3 gap-3 rounded-xl bg-slate-50/80 p-3 ring-1 ring-slate-100"
                >
                  <Indicator
                    label="PPC da semana"
                    loading={!item}
                    tone={ppcState}
                    value={closed ? `${Math.round(closed.percent)}%` : '—'}
                    state={closed ? `Semana de ${formatDate(closed.weekStart)}` : 'Sem semana apurada'}
                  />
                  <Indicator
                    label="Restrições vencidas"
                    loading={!item}
                    tone={restrictionState}
                    value={overdueRestrictions}
                    state={overdueRestrictions > 0 ? (overdueRestrictions === 1 ? 'Prazo vencido' : 'Prazos vencidos') : 'Em dia'}
                  />
                  <Indicator
                    label="Takt vencido"
                    loading={!item}
                    tone={wagonState}
                    value={overdueWagons}
                    state={overdueWagons > 0 ? (overdueWagons === 1 ? 'Vagão atrasado' : 'Vagões atrasados') : 'Em dia'}
                  />
                </dl>
                {inProduction > 0 && (
                  <div data-tour="obras-card-progress" className="mx-5 mt-4">
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span>
                        Progresso em produção · {inProduction} {inProduction === 1 ? 'vagão' : 'vagões'}
                      </span>
                      <span className="font-semibold tabular-nums text-slate-700">{Math.round(progress)}%</span>
                    </div>
                    <div
                      className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100"
                      role="progressbar"
                      aria-label={`Progresso ponderado dos vagões em produção de ${work.name}`}
                      aria-valuenow={Math.round(progress)}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-brand-500 to-brand-700 transition-all"
                        style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
                      />
                    </div>
                  </div>
                )}
                <span
                  data-tour="obras-card-open"
                  className="mx-5 mb-5 mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-primary"
                >
                  Abrir planejamento <ArrowRight size={14} className="transition-transform group-hover:translate-x-0.5" />
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
