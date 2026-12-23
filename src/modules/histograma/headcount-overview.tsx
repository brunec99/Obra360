'use client';
import Link from 'next/link';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Link2, RefreshCw } from 'lucide-react';
import {
  CONTRACTOR_LABEL,
  OTHERS_LABEL,
  OWN_LABEL,
  addDays,
  crewsOfDay,
  formatDay,
  headcountCatalog,
  headcountRanking,
  headcountSeries,
  headcountSummary,
  isIsoDate,
  isWeekend,
  launchedDays,
  registeredCompanies,
  registryCoverage,
  weekdayName,
  workdaysBetween,
  type HeadcountCut,
  type HeadcountEntry,
  type HeadcountGrain,
  type HeadcountRankRow,
  type HeadcountSeries,
  type RegistryCoverage,
} from '@/domain/headcount';
import { usePlanningBase } from '@/modules/planejamento/planning-provider';
import { Callout, Empty, LoadState, Missing, StatCard } from '@/modules/planejamento/ui';
import { TabHeader } from '@/modules/layout/tab-header';
import { useToast } from '@/modules/layout/toast';
import { useConfirm } from '@/modules/layout/confirm';
import { CHART, seriesColor } from '@/shared/palette';
import { workPath } from '@/shared/format';
import { useHeadcount } from './api';
import { HeadcountGuide } from './headcount-guide';
import { PresenceView } from './presence-view';

/** Tela da aba 3.2, Histograma de mão de obra (11/11/2026). Desde 04/12/2026 uma página só: o guia, a lista de
 * presença (única entrada do efetivo, com avulso) e, embaixo, o efetivo do dia, os cartões do período, o histograma
 * empilhado, os rankings por empresa e função e a ligação com o cadastro. Tudo é calculado no navegador sobre o
 * efetivo inteiro da obra.
 * Desde 30/11/2026 o quadro "Ligação com o cadastro da obra" mostra as empresas lançadas com nome fora do cadastro de
 * empreiteiros (Configurações) e as unifica. */

type Preset = '30' | '90' | '180' | '365' | 'tudo';
const PRESETS: { id: Preset; label: string }[] = [
  { id: '30', label: '30 dias' },
  { id: '90', label: '90 dias' },
  { id: '180', label: '6 meses' },
  { id: '365', label: '12 meses' },
  { id: 'tudo', label: 'Tudo' },
];
const GRAINS: { id: HeadcountGrain; label: string }[] = [
  { id: 'dia', label: 'Dia' },
  { id: 'semana', label: 'Semana' },
  { id: 'mes', label: 'Mês' },
];
const CUTS: { id: HeadcountCut; label: string }[] = [
  { id: 'vinculo', label: 'Próprio × empreiteiro' },
  { id: 'empresa', label: 'Empresa' },
  { id: 'funcao', label: 'Função' },
];
const OWN_COLOR = CHART.planned;
const CONTRACTOR_COLOR = '#eb6834';
const OTHERS_COLOR = CHART.gridStrong;
const number = (value: number, digits = 0) =>
  value.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { id: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
      {options.map(option => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
          className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${value === option.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

const colorOf = (key: string, index: number) =>
  key === OWN_LABEL ? OWN_COLOR : key === CONTRACTOR_LABEL ? CONTRACTOR_COLOR : key === OTHERS_LABEL ? OTHERS_COLOR : seriesColor(index);

/** Barras empilhadas em HTML: uma coluna por período, com o total em cima e o detalhe no título e na
 * tabela "ver os números" abaixo do gráfico (a cor nunca é a única pista). */
function StackedBars({ series, grain }: { series: HeadcountSeries; grain: HeadcountGrain }) {
  const max = Math.max(1, ...series.points.map(point => point.total));
  const dense = series.points.length > 40;
  const every = Math.max(1, Math.ceil(series.points.length / 14));
  const digits = grain === 'dia' ? 0 : 1;
  return (
    <div>
      <div className="flex h-64 items-end gap-px overflow-x-auto pb-1" role="img" aria-label="Efetivo por período, empilhado">
        {series.points.map((point, index) => (
          <div
            key={point.start}
            className="group flex h-full min-w-[6px] flex-1 flex-col justify-end"
            title={`${grain === 'semana' ? 'Semana de ' : ''}${point.label}: ${number(point.total, digits)}\n${series.keys
              .filter(key => point.values[key] > 0)
              .map(key => `${key}: ${number(point.values[key], digits)}`)
              .join('\n')}`}
          >
            {!dense && (
              <span className="mb-0.5 text-center text-[10px] font-semibold tabular-nums text-slate-500">{number(point.total)}</span>
            )}
            <div
              className="flex flex-col-reverse overflow-hidden rounded-t-sm group-hover:opacity-80"
              style={{ height: `${(point.total / max) * 88}%` }}
            >
              {series.keys.map((key, k) =>
                point.values[key] > 0 ? <div key={key} style={{ flexGrow: point.values[key], backgroundColor: colorOf(key, k) }} /> : null,
              )}
            </div>
            <span className="mt-1 h-4 truncate text-center text-[10px] tabular-nums text-slate-400">
              {index % every === 0 ? point.label : ''}
            </span>
          </div>
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
        {series.keys.map((key, k) => (
          <li key={key} className="flex items-center gap-1.5 text-xs text-slate-600">
            <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: colorOf(key, k) }} />
            {key}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Ranking({ rows, color, limit = 12 }: { rows: HeadcountRankRow[]; color: (row: HeadcountRankRow) => string; limit?: number }) {
  const [all, setAll] = useState(false);
  if (!rows.length) return <Empty>Sem lançamentos no período.</Empty>;
  const max = rows[0].manDays;
  const shown = all ? rows : rows.slice(0, limit);
  return (
    <div>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-100 text-left text-[11px] font-bold uppercase tracking-wider text-slate-400">
            <th className="py-2 font-bold">Nome</th>
            <th className="w-20 py-2 text-right font-bold" title="Soma de pessoas × dias no período">
              Homens-dia
            </th>
            <th className="w-16 py-2 text-right font-bold" title="Tamanho típico da equipe nos dias em que esteve na obra">
              Média
            </th>
            <th className="w-14 py-2 text-right font-bold" title="Dias com presença no período">
              Dias
            </th>
          </tr>
        </thead>
        <tbody className={all ? 'block max-h-[30rem] overflow-y-auto [&>tr]:table [&>tr]:w-full [&>tr]:table-fixed' : undefined}>
          {shown.map(row => (
            <tr key={row.name} className="border-b border-slate-50">
              <td className="py-1.5 pr-3">
                <span className="block truncate text-slate-700" title={row.name}>
                  {row.name}
                </span>
                <span aria-hidden className="mt-1 block h-1.5 rounded-full bg-slate-100">
                  <span
                    className="block h-1.5 rounded-full"
                    style={{ width: `${Math.max(2, (row.manDays / max) * 100)}%`, backgroundColor: color(row) }}
                  />
                </span>
              </td>
              <td className="w-20 py-1.5 text-right font-semibold tabular-nums text-slate-900">{number(row.manDays)}</td>
              <td className="w-16 py-1.5 text-right tabular-nums text-slate-600">{number(row.averagePresent, 1)}</td>
              <td className="w-14 py-1.5 text-right tabular-nums text-slate-400">{row.daysPresent}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > limit && (
        <button type="button" className="text-link mt-3 text-xs" onClick={() => setAll(value => !value)}>
          {all ? 'Mostrar só as maiores' : `Ver todas (${rows.length})`}
        </button>
      )}
    </div>
  );
}

/** Quanto do efetivo está em empresa do cadastro da obra e, para o resto, o gesto de unificar: escolher a
 * empresa do cadastro e levar todos os lançamentos para ela. Sem empresa de fora, o quadro some. */
function RegistryLink({
  coverage,
  registered,
  settingsHref,
  canEdit,
  busy,
  onUnify,
}: {
  coverage: RegistryCoverage;
  registered: string[];
  settingsHref: string;
  canEdit: boolean;
  busy: boolean;
  onUnify: (from: string, to: string) => void;
}) {
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [all, setAll] = useState(false);
  if (!coverage.unregistered.length) return null;
  const share = coverage.manDays > 0 ? (coverage.linkedManDays / coverage.manDays) * 100 : 0;
  const shown = all ? coverage.unregistered : coverage.unregistered.slice(0, 8);
  return (
    <section data-tour="headcount-registry" className="panel mt-6 p-5" aria-labelledby="hc-registry-title">
      <h2 id="hc-registry-title" className="text-base font-bold text-slate-900">
        Ligação com o cadastro da obra
      </h2>
      <p className="mb-3 text-sm text-slate-500">
        {number(share)}% dos {number(coverage.manDays)} homens-dia lançados na obra estão em empresa do cadastro de empreiteiros (ou são mão
        de obra própria). {coverage.unregistered.length}{' '}
        {coverage.unregistered.length === 1 ? 'empresa foi lançada' : 'empresas foram lançadas'} com nome que não existe no cadastro: o
        efetivo delas não cruza com o planejamento.{' '}
        <Link className="text-link" href={settingsHref}>
          Abrir o cadastro
        </Link>
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs font-semibold text-slate-500">
              <th className="py-1.5 pr-3">Empresa lançada</th>
              <th className="py-1.5 pr-3 text-right">Homens-dia</th>
              <th className="py-1.5 pr-3 text-right">Dias</th>
              <th className="py-1.5 pr-3">Último dia</th>
              {canEdit && <th className="py-1.5">É a mesma que (cadastro)</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {shown.map(row => (
              <tr key={row.name}>
                <td className="py-1.5 pr-3 font-semibold text-slate-800">{row.name}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{number(row.manDays)}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{number(row.daysPresent)}</td>
                <td className="py-1.5 pr-3 tabular-nums text-slate-600">{formatDay(row.lastDay)}</td>
                {canEdit && (
                  <td className="py-1.5">
                    <div className="flex items-center gap-2">
                      <select
                        className="field min-w-40 py-1"
                        aria-label={`Empresa do cadastro que corresponde a ${row.name}`}
                        value={targets[row.name] ?? ''}
                        onChange={event => setTargets(current => ({ ...current, [row.name]: event.target.value }))}
                      >
                        <option value="">Escolha…</option>
                        {registered.map(name => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="button-secondary whitespace-nowrap"
                        disabled={busy || !targets[row.name]}
                        onClick={() => onUnify(row.name, targets[row.name])}
                      >
                        <Link2 size={14} aria-hidden />
                        Unificar
                      </button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {coverage.unregistered.length > 8 && (
        <button type="button" className="text-link mt-3 text-xs" onClick={() => setAll(value => !value)}>
          {all ? 'Mostrar só as maiores' : `Ver todas (${coverage.unregistered.length})`}
        </button>
      )}
      {canEdit && (
        <p className="mt-3 text-xs text-slate-500">
          Se a empresa ainda não existe no cadastro, cadastre-a em Configurações com o mesmo nome lançado aqui: ela sai desta lista sem
          precisar unificar.
        </p>
      )}
    </section>
  );
}

/** O efetivo do dia escolhido na lista de presença, só para ver (04/12/2026): é o que a lista copiada escreveu, por
 * empresa e função, e o que o Diário de Obra (3.4) usa como mão de obra. Dia de antes da lista mostra o que foi
 * lançado na planilha ou à mão. */
function DayHeadcount({ entries, day, today, diarySent }: { entries: HeadcountEntry[]; day: string; today: string; diarySent: boolean }) {
  const crews = crewsOfDay(entries, day);
  const dayTotal = crews.reduce((sum, crew) => sum + crew.total, 0);
  const fromList = crews.every(crew => crew.rows.every(entry => entry.origin === 'lista'));
  return (
    <section data-tour="headcount-day" className="panel mb-6 p-5" aria-labelledby="hc-day">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="hc-day" className="text-base font-bold text-slate-900">
          Efetivo do dia
        </h2>
        <p className="text-sm text-slate-500">
          {formatDay(day)} ({weekdayName(day)}
          {isWeekend(day) ? ', fim de semana' : ''}
          {day === today ? ', hoje' : ''}) · {number(dayTotal)} {dayTotal === 1 ? 'pessoa' : 'pessoas'} em {crews.length}{' '}
          {crews.length === 1 ? 'empresa' : 'empresas'}
        </p>
      </div>
      <p className="mb-4 text-sm text-slate-500">
        {crews.length === 0
          ? 'Nenhuma lista copiada neste dia. O efetivo aparece aqui quando a lista da manhã (ou a da tarde, se não houver a da manhã) é copiada.'
          : fromList
            ? 'Vem da lista de presença copiada (a da manhã; a da tarde só quando não há a da manhã). Para mudar, corrija a lista acima e copie de novo. É a mão de obra do Diário de Obra (3.4).'
            : 'Lançado antes da lista de presença (planilha ou à mão). Copiar uma lista deste dia substitui estas linhas.'}
      </p>
      {diarySent && (
        <div className="mb-4">
          <Callout tone="warning">
            O Diário de Obra deste dia já foi enviado ao Sienge. Uma lista copiada agora muda o histograma, mas não o diário que está no
            Sienge.
          </Callout>
        </div>
      )}
      {crews.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {crews.map(crew => (
            <div key={crew.company} className="rounded-xl border border-slate-200">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2">
                <span className="min-w-0 truncate text-sm font-bold text-slate-800">
                  {crew.company}
                  {crew.own && <span className="badge-muted ml-2">próprio</span>}
                </span>
                <span className="text-sm font-bold tabular-nums text-slate-900">{crew.total}</span>
              </div>
              <ul className="divide-y divide-slate-50">
                {crew.rows.map(entry => (
                  <li key={entry.id} className="flex items-center gap-2 px-3 py-1.5">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-slate-700">{entry.role}</span>
                      {entry.note && <span className="block truncate text-xs text-warning">{entry.note}</span>}
                    </span>
                    <span className="text-sm font-semibold tabular-nums text-slate-900">{entry.quantity}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** A página da aba. O `Suspense` é o que o Next pede para `useSearchParams` (o dia pode vir em `?dia=`, do link do
 * Diário de Obra). */
export function HeadcountOverview({ workId }: { workId: string }) {
  return (
    <Suspense fallback={<LoadState rows={8} />}>
      <HeadcountPage workId={workId} />
    </Suspense>
  );
}

/** Desde 04/12/2026 uma página só, de cima para baixo: o guia, a lista de presença (a única entrada do efetivo, com
 * avulso), o efetivo do dia escolhido na lista, os cartões do período, o histograma empilhado, os rankings por
 * empresa e função e a ligação com o cadastro. A Folha do dia de lançar à mão e o "Repetir o último dia" saíram;
 * `?visao=presenca` dos links antigos cai nesta mesma página. */
function HeadcountPage({ workId }: { workId: string }) {
  const linkedDay = useSearchParams().get('dia');
  // Do planejamento a tela só lê a obra, o perfil, as equipes (cadastro de empreiteiros) e o "hoje": abre pela
  // base, sem esperar a carga completa (22/12/2026). O efetivo tem leitura própria (`useHeadcount`).
  const context = usePlanningBase();
  const { state, reload, execute } = useHeadcount(workId);
  const { toast } = useToast();
  const confirm = useConfirm();
  const [preset, setPreset] = useState<Preset>('90');
  const [grain, setGrain] = useState<HeadcountGrain>('semana');
  const [cut, setCut] = useState<HeadcountCut>('vinculo');
  const [pickedDay, setPickedDay] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [retrying, setRetrying] = useState(false);

  if (context.state !== 'ready') return <LoadState error={context.state === 'error'} />;
  const { planning } = context;
  const work = planning.data.works.find(w => w.id === workId);
  const actor = planning.data.users.find(u => u.id === context.actorId);
  if (!work || !actor?.workIds.includes(workId)) return <Missing label="Obra não encontrada" />;
  // "Hoje" no fuso da obra (America/Sao_Paulo), o mesmo das outras abas.
  const today = planning.today;
  // O dia da lista e do efetivo do dia: o escolhido, o do link (`?dia=`, nunca futuro) ou hoje.
  const day = pickedDay ?? (linkedDay && isIsoDate(linkedDay) && linkedDay <= today ? linkedDay : today);

  const header = (
    <TabHeader
      workId={workId}
      section="histograma"
      helpTitle="Como funciona: histograma de mão de obra"
      description="Quem está na obra em cada turno, pela lista de presença com a documentação de cada pessoa, e o efetivo por empresa e função."
      help={
        <>
          <p>
            O efetivo entra só pela lista de presença: o almoxarife marca quem está na obra em cada turno (manhã e tarde), entre os
            funcionários da obra no portal de documentação, ou põe um avulso (nome, empresa e função).
          </p>
          <p>
            Cada pessoa aparece com a marca da documentação lida do portal. Ao copiar a mensagem para o grupo da obra, a lista da manhã vira
            o efetivo do dia por empresa e função (a da tarde só quando não há a da manhã). Errou? Corrija a lista e copie de novo.
          </p>
          <p>
            O efetivo alimenta os gráficos desta página, a mão de obra do Diário de Obra (3.4), os Dashboards e a Claudia. O guia no alto da
            página explica cada passo e de onde vem cada dado.
          </p>
          <p>Nas visões por semana e por mês, o número é a média por dia útil lançado; sábado e domingo ficam fora da média.</p>
          <p>
            Empresa com nome que não está no cadastro de empreiteiros da obra aparece no quadro “Ligação com o cadastro da obra”, no fim da
            página, onde dá para unificá-la com a empresa do cadastro.
          </p>
        </>
      }
    />
  );

  // Cadastro "Empreiteiros e equipes" das Configurações da obra: o mesmo que o médio e o curto prazo usam.
  const registered = registeredCompanies(planning.data.teams.filter(team => team.workId === workId));
  const presence = (
    <PresenceView
      workId={workId}
      work={work}
      today={today}
      day={day}
      onDayChange={setPickedDay}
      actorName={actor.name}
      registered={registered}
      histogramRoles={state.status === 'ready' ? headcountCatalog(state.data.entries, registered).roles : []}
      onHeadcountChanged={() => void reload()}
    />
  );
  const top = (
    <>
      {header}
      <HeadcountGuide />
      {presence}
      <h2 className="mb-4 mt-8 border-t border-slate-200 pt-6 text-lg font-bold text-slate-900">Efetivo da obra</h2>
    </>
  );

  if (state.status === 'loading')
    return (
      <>
        {top}
        <LoadState rows={6} />
      </>
    );
  if (state.status === 'error')
    return (
      <>
        {top}
        <div className="panel space-y-4 p-6">
          <Callout tone="danger" role="alert">
            Não foi possível carregar o histograma. {state.message}
          </Callout>
          <button
            type="button"
            className="button-ghost"
            disabled={retrying}
            onClick={() => {
              setRetrying(true);
              reload().finally(() => setRetrying(false));
            }}
          >
            <RefreshCw size={15} aria-hidden />
            {retrying ? 'Tentando…' : 'Tentar de novo'}
          </button>
        </div>
      </>
    );
  if (state.status === 'unavailable')
    return (
      <>
        {top}
        <Callout tone="warning" role="status">
          O histograma ainda não foi ativado no banco: aplique a migração 0045.
        </Callout>
      </>
    );

  const { entries, canEdit, sentDiaryDays } = state.data;
  const days = launchedDays(entries);
  const lastDay = days.at(-1);
  const firstDay = days[0];
  const filter = { from: preset === 'tudo' ? (firstDay ?? today) : addDays(today, -(Number(preset) - 1)), to: today };
  const summary = headcountSummary(entries, filter);
  const series = headcountSeries(entries, filter, grain, cut);
  const companies = headcountRanking(entries, filter, 'empresa');
  const roles = headcountRanking(entries, filter, 'funcao');
  const coverage = registryCoverage(entries, registered);
  const settingsHref = workPath(workId, 'configuracoes');
  const lastTotal = lastDay ? entries.filter(e => e.workedOn === lastDay).reduce((sum, e) => sum + e.quantity, 0) : 0;
  const idleWorkdays = lastDay ? workdaysBetween(lastDay, today) : 0;

  const unify = async (from: string, to: string) => {
    const ok = await confirm({
      title: `Unificar ${from} com ${to}?`,
      description: `Todos os lançamentos de ${from} nesta obra passam a ser de ${to}. Onde as duas têm a mesma função no mesmo dia, as quantidades somam. Não há desfazer.`,
      confirmLabel: 'Unificar',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await execute({ type: 'unify_company', workId, from, to });
      toast({ title: `${from} agora é ${to}` });
    } catch (error) {
      toast({ title: 'Não foi possível gravar', description: error instanceof Error ? error.message : undefined, tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {top}

      <div data-tour="headcount-cards" className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Efetivo no último dia lançado"
          value={lastDay ? number(lastTotal) : '—'}
          hint={
            lastDay
              ? `${formatDay(lastDay)} (${weekdayName(lastDay)})${idleWorkdays > 1 ? ` · ${idleWorkdays} dias úteis sem lista` : ''}`
              : 'Nenhum dia lançado ainda'
          }
          tone={idleWorkdays > 1 ? 'warning' : 'default'}
        />
        <StatCard label="Média por dia útil" value={number(summary.dailyAverage, 1)} hint={`no período · ${summary.days} dias lançados`} />
        <StatCard
          label="Pico do período"
          value={number(summary.peak)}
          hint={summary.peakDay ? `em ${formatDay(summary.peakDay)} (${weekdayName(summary.peakDay)})` : '—'}
        />
        <StatCard
          label="Empreiteiros"
          value={`${number(summary.contractorShare * 100)}%`}
          hint={`dos ${number(summary.manDays)} homens-dia · ${summary.companies} empresas`}
        />
      </div>

      <DayHeadcount entries={entries} day={day} today={today} diarySent={sentDiaryDays.includes(day)} />

      {/* Histograma */}
      <section data-tour="headcount-chart" className="panel mb-6 p-5" aria-labelledby="hc-chart">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="hc-chart" className="text-base font-bold text-slate-900">
              {grain === 'dia' ? 'Efetivo por dia' : grain === 'semana' ? 'Efetivo médio por semana' : 'Efetivo médio por mês'}
            </h2>
            <p className="text-sm text-slate-500">
              {grain === 'dia'
                ? 'Total de pessoas lançadas em cada dia.'
                : 'Média de pessoas por dia útil lançado; sábado e domingo ficam fora da média.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Segmented label="Período" value={preset} options={PRESETS} onChange={setPreset} />
            <Segmented label="Agrupar o tempo por" value={grain} options={GRAINS} onChange={setGrain} />
            <Segmented label="Empilhar por" value={cut} options={CUTS} onChange={setCut} />
          </div>
        </div>
        {series.points.length === 0 ? (
          <Empty>Sem lançamentos no período. Aumente o período.</Empty>
        ) : (
          <StackedBars series={series} grain={grain} />
        )}
      </section>

      <div data-tour="headcount-ranking" className="grid gap-6 lg:grid-cols-2">
        <section className="panel p-5" aria-labelledby="hc-companies-title">
          <h2 id="hc-companies-title" className="text-base font-bold text-slate-900">
            Por empresa
          </h2>
          <p className="mb-3 text-sm text-slate-500">{companies.length} empresas no período · azul é mão de obra própria</p>
          <Ranking rows={companies} color={row => (row.own ? OWN_COLOR : CONTRACTOR_COLOR)} />
        </section>
        <section className="panel p-5" aria-labelledby="hc-roles-title">
          <h2 id="hc-roles-title" className="text-base font-bold text-slate-900">
            Por função
          </h2>
          <p className="mb-3 text-sm text-slate-500">{roles.length} funções no período</p>
          <Ranking rows={roles} color={() => seriesColor(6)} />
        </section>
      </div>

      <RegistryLink coverage={coverage} registered={registered} settingsHref={settingsHref} canEdit={canEdit} busy={busy} onUnify={unify} />
    </>
  );
}
