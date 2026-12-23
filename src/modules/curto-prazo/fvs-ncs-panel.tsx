'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ClipboardList, RefreshCw, SquareCheck, X } from 'lucide-react';
import { formatCnpj, type ContractorVia } from '@/domain/hub-contractors';
import {
  filterNcs,
  groupNcsByContractor,
  NC_SITUATION_LABELS,
  NC_SITUATIONS,
  ncCommitmentDraft,
  ncInWeek,
  ncOverdue,
  ncPavimentos,
  ncScheduleLabel,
  ncSeverityLabel,
  NO_CONTRACTOR,
  NO_CONTRACTOR_LABEL,
  type FvsNcFilter,
  type FvsNcGroup,
  type FvsNcItem,
  type NcCommitmentDraft,
  type NcKind,
  type NcSchedule,
  type NcScheduleTone,
} from '@/domain/fvs-ncs';
import type { FvsNcsState } from '@/modules/curto-prazo/use-fvs-ncs';
import { useContextMenu, type ContextMenuSpec } from '@/modules/layout/context-menu';

/** O painel "NCs da FVS" da planilha do curto prazo (09/12/2026, etapa 1 da proposta ao Thiago e ao Wissner).
 *
 * Encosta à direita, por cima da planilha e sem escurecer o fundo: o planejador marca NCs e continua vendo a semana.
 * Regras da página aprovada: agrupado por empreiteiro, do que tem mais NC aberta para o que tem menos (A2); filtros
 * de situação, pavimento e busca (A3); marcar e "Levar para a semana N", com a data de início (segunda-feira por
 * padrão) e a equipe quando o empreiteiro tem mais de uma (A4); a NC já na semana mostra "na semana N" e não repete
 * (A6); "Sem empreiteiro" fica por último e não pode ser levada (A7). Quem não pode editar a semana vê a lista, mas
 * o botão explica por quê. Fechado e aberto são lembrados pelo navegador (chave em `commitments-overview.tsx`). */

const dayMonth = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const timeOf = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
};
const SCHEDULE_TONE: Record<NcScheduleTone, string> = {
  planned: 'border-primary-ring bg-primary-soft text-primary-ink',
  done: 'border-success-ring bg-success-soft text-emerald-800',
  missed: 'border-danger-ring bg-danger-soft text-rose-800',
};

export interface FvsNcsPanelProps {
  open: boolean;
  onClose: () => void;
  state: FvsNcsState;
  /** Semana analisada (segunda-feira) e seu número. */
  week: string;
  weekNumber: (weekStart: string) => number;
  today: string;
  /** As empresas do cadastro "Empreiteiros e equipes" da obra, para casar o nome da FVS. */
  registeredCompanies: readonly string[];
  /** Configurações da obra, onde se liga a empresa ao Hub ou se cadastra o empreiteiro (etapa 2). */
  settingsHref: string;
  teamsOfCompany: (company: string) => { id: string; name: string }[];
  /** Por NC, as linhas da planilha que a programam (`ncScheduleOf`). */
  schedule: Map<string, NcSchedule[]>;
  /** Por que não dá para levar nesta semana ('' quando dá): semana encerrada, leitor etc. */
  createHint: string;
  /** Cria uma linha por rascunho; resolve `true` quando todas gravaram. */
  onCreate: (drafts: NcCommitmentDraft[]) => Promise<boolean>;
}

export function FvsNcsPanel({
  open,
  onClose,
  state,
  week,
  weekNumber,
  today,
  registeredCompanies,
  settingsHref,
  teamsOfCompany,
  schedule,
  createHint,
  onCreate,
}: FvsNcsPanelProps) {
  const [filter, setFilter] = useState<FvsNcFilter>({ situacao: 'abertas' });
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [teamChoice, setTeamChoice] = useState<Record<string, string>>({});
  // A data de início é guardada com a semana: trocar a semana analisada volta à segunda-feira dela.
  const [start, setStart] = useState<{ week: string; date: string }>({ week, date: '' });
  const startDate = start.week === week ? start.date : '';
  const setStartDate = (date: string) => setStart({ week, date });
  const [saving, setSaving] = useState(false);
  const menu = useContextMenu();

  const response = state.response;
  const openNcs = useMemo(() => (response?.available ? response.open : []), [response]);
  const links = useMemo(() => (response?.available ? response.links : []), [response]);
  const groups = useMemo(
    () => groupNcsByContractor(openNcs, registeredCompanies, today, links),
    [openNcs, registeredCompanies, today, links],
  );
  // O filtro Ficha / Apontamento só aparece quando a FVS informa o tipo (etapa 2, 10/12/2026).
  const hasKinds = useMemo(() => openNcs.some(item => item.tipo !== null), [openNcs]);
  const pavimentos = useMemo(() => ncPavimentos(openNcs), [openNcs]);
  const itemsById = useMemo(() => new Map(openNcs.map(item => [item.id, item])), [openNcs]);
  const groupOf = useMemo(() => {
    const map = new Map<string, FvsNcGroup>();
    for (const group of groups) for (const item of group.items) map.set(item.id, group);
    return map;
  }, [groups]);
  // Esc fecha, como a janela da Claudia.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;

  const takable = (item: FvsNcItem, group: FvsNcGroup) => group.key !== NO_CONTRACTOR && !ncInWeek(schedule.get(item.id), week);
  const chosen = [...selected].map(id => itemsById.get(id)).filter((item): item is FvsNcItem => !!item);
  const chosenTakable = chosen.filter(item => {
    const group = groupOf.get(item.id);
    return group ? takable(item, group) : false;
  });
  const toggle = (id: string, on: boolean) =>
    setSelected(current => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const toggleGroup = (group: FvsNcGroup, visible: FvsNcItem[], on: boolean) =>
    setSelected(current => {
      const next = new Set(current);
      for (const item of visible) {
        if (!takable(item, group)) continue;
        if (on) next.add(item.id);
        else next.delete(item.id);
      }
      return next;
    });
  const teamFor = (group: FvsNcGroup) => {
    const teams = teamsOfCompany(group.company);
    if (teams.length === 1) return teams[0].id;
    return teamChoice[group.key] || null;
  };
  /** Sem `items`, as marcadas que se podem levar, como o botão do rodapé; com `items`, só essas (o menu do botão
   * direito numa NC não marcada), e a marcação das outras fica como está. */
  const create = async (items?: FvsNcItem[]) => {
    const list = items ?? chosenTakable;
    if (!list.length || createHint || saving) return;
    const drafts = list.map(item =>
      ncCommitmentDraft(item, groupOf.get(item.id)!, {
        weekStart: week,
        startDate: startDate || undefined,
        teamId: teamFor(groupOf.get(item.id)!),
      }),
    );
    setSaving(true);
    try {
      if (await onCreate(drafts))
        setSelected(current => (items ? new Set([...current].filter(id => !items.some(item => item.id === id))) : new Set()));
    } finally {
      setSaving(false);
    }
  };

  /** Menu do botão direito no card da NC (22/12/2026, modelo "Menu do botão direito", aprovado): "Levar para a semana
   * N" e marcar ou desmarcar, com as travas da caixa de marcar e do botão (`takable`, `createHint`); NC que não se leva
   * não tem item, e vale o menu geral. Numa NC marcada, com outras marcadas, "Levar" é o do rodapé (regra 7). */
  const ncMenu = (item: FvsNcItem, group: FvsNcGroup): ContextMenuSpec => {
    const can = takable(item, group) && !createHint;
    const marked = selected.has(item.id);
    const target = `semana ${weekNumber(week)}`;
    if (marked && chosen.length > 1) {
      // As mesmas travas do botão do rodapé: alguma marcada que se leva e a semana aberta para quem clica.
      const takeMarked = total > 0 && !createHint;
      return {
        title: `${chosen.length} NCs marcadas`,
        items: [
          takeMarked && { label: `Levar ${total} para a ${target}`, icon: ArrowRight, disabled: saving, onSelect: () => void create() },
          { type: 'separator' },
          can && { label: 'Desmarcar a NC', icon: X, onSelect: () => toggle(item.id, false) },
        ],
      };
    }
    return {
      title: `NC ${item.numero ?? '—'}`,
      items: [
        can && { label: `Levar para a ${target}`, icon: ArrowRight, disabled: saving, onSelect: () => void create([item]) },
        { type: 'separator' },
        can && {
          label: marked ? 'Desmarcar a NC' : 'Marcar a NC',
          icon: marked ? X : SquareCheck,
          onSelect: () => toggle(item.id, !marked),
        },
      ],
    };
  };

  const subtitle = state.loading
    ? 'Lendo a FVS…'
    : state.error
      ? state.error
      : response?.available
        ? `${response.fvsWork} na FVS · ${openNcs.length} NC${openNcs.length === 1 ? '' : 's'} aberta${openNcs.length === 1 ? '' : 's'}${timeOf(response.readAt) ? ` · lidas às ${timeOf(response.readAt)}` : ''}`
        : response
          ? response.message
          : '';
  const total = chosenTakable.length;
  const monday = week;
  const saturday = (() => {
    const d = new Date(`${week}T00:00:00`);
    d.setDate(d.getDate() + 5);
    return d.toISOString().slice(0, 10);
  })();

  return (
    <aside
      role="complementary"
      aria-label="NCs da FVS"
      data-testid="painel-ncs-fvs"
      className="fixed inset-y-0 right-0 z-[60] flex w-full max-w-md flex-col border-l border-slate-200 bg-white text-slate-700 shadow-[0_24px_60px_-12px_rgba(5,32,47,0.22),0_2px_6px_rgba(5,32,47,0.08)] print:hidden"
    >
      <header className="flex items-start gap-2 border-b border-slate-200 px-4 py-3">
        <ClipboardList size={18} className="mt-0.5 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold text-slate-900">NCs da FVS</h2>
          <p className="truncate text-xs text-slate-500" title={subtitle}>
            {subtitle}
          </p>
        </div>
        <button
          type="button"
          className="button-ghost px-2 py-1 text-xs"
          onClick={state.reload}
          disabled={state.loading}
          title="Ler de novo na FVS (ignora os 2 minutos de cache)"
        >
          <RefreshCw size={14} className={state.loading ? 'animate-spin' : ''} aria-hidden />
          Reler
        </button>
        <button type="button" className="button-ghost px-2 py-1" onClick={onClose} aria-label="Fechar o painel NCs da FVS">
          <X size={16} aria-hidden />
        </button>
      </header>

      {response?.available && (
        <div className="grid grid-cols-2 gap-2 border-b border-slate-100 px-4 py-2 text-xs">
          <label className="flex flex-col gap-0.5 font-semibold text-slate-600">
            Situação
            <select
              className="field py-1 text-xs"
              value={filter.situacao}
              onChange={e => setFilter(f => ({ ...f, situacao: e.target.value as FvsNcFilter['situacao'] }))}
            >
              {NC_SITUATIONS.map(s => (
                <option key={s} value={s}>
                  {NC_SITUATION_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-0.5 font-semibold text-slate-600">
            Pavimento
            <select
              className="field py-1 text-xs"
              value={filter.pavimento ?? ''}
              onChange={e => setFilter(f => ({ ...f, pavimento: e.target.value || undefined }))}
            >
              <option value="">Todos</option>
              {pavimentos.map(p => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          {hasKinds && (
            <label className="col-span-2 flex flex-col gap-0.5 font-semibold text-slate-600">
              Tipo
              <select
                className="field py-1 text-xs"
                value={filter.tipo ?? ''}
                onChange={e => setFilter(f => ({ ...f, tipo: (e.target.value || undefined) as NcKind | undefined }))}
              >
                <option value="">NC de ficha e apontamento</option>
                <option value="ficha">NC de ficha</option>
                <option value="apontamento">Apontamento</option>
              </select>
            </label>
          )}
          <label className="col-span-2 flex flex-col gap-0.5 font-semibold text-slate-600">
            Buscar
            <input
              type="search"
              className="field py-1 text-xs"
              placeholder="Número, descrição, serviço, local ou empreiteiro"
              value={filter.busca ?? ''}
              onChange={e => setFilter(f => ({ ...f, busca: e.target.value || undefined }))}
            />
          </label>
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-4 py-3">
        {!response && !state.error && <p className="text-sm text-slate-500">Lendo a FVS…</p>}
        {state.error && !response && (
          <p role="alert" className="callout callout-danger">
            {state.error}
          </p>
        )}
        {response && !response.available && (
          <p role="status" className={`callout ${response.reason === 'error' ? 'callout-danger' : 'callout-warning'}`}>
            {response.message}
            {response.reason === 'unmatched' && ' A obra da FVS é encontrada pela sigla ou pelo nome da obra; confira os dois cadastros.'}
          </p>
        )}
        {response?.available && openNcs.length === 0 && <p className="text-sm text-slate-500">Nenhuma NC aberta na FVS para esta obra.</p>}
        {response?.available &&
          groups.map(group => {
            const visible = filterNcs(group.items, filter, today);
            if (!visible.length) return null;
            const inWeek = group.items.filter(item => ncInWeek(schedule.get(item.id), week)).length;
            const teams = teamsOfCompany(group.company);
            const takableVisible = visible.filter(item => takable(item, group));
            const allChosen = takableVisible.length > 0 && takableVisible.every(item => selected.has(item.id));
            const noContractor = group.key === NO_CONTRACTOR;
            return (
              <details key={group.key} open className="group/nc mb-3 rounded-xl border border-slate-200">
                <summary className="flex cursor-pointer list-none items-center gap-2 rounded-t-xl bg-slate-50 px-3 py-2 text-xs">
                  {!noContractor && (
                    <input
                      type="checkbox"
                      className="accent-primary"
                      checked={allChosen}
                      disabled={!takableVisible.length || !!createHint}
                      aria-label={`Marcar todas as NCs de ${group.company}`}
                      onClick={e => e.stopPropagation()}
                      onChange={e => toggleGroup(group, visible, e.target.checked)}
                    />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate font-bold text-slate-900">{noContractor ? NO_CONTRACTOR_LABEL : group.company}</span>
                      {group.via && <ViaBadge via={group.via} />}
                    </span>
                    {!noContractor && (group.via === 'portal' || group.cnpj) && (
                      <span className="block truncate text-[11px] text-slate-500" title="Empreiteiro no cadastro único do Hub">
                        {[group.fvsName !== group.company ? group.fvsName : '', formatCnpj(group.cnpj)].filter(Boolean).join(' · ')}
                      </span>
                    )}
                    <span className="block text-slate-500">
                      {group.counts.open} aberta{group.counts.open === 1 ? '' : 's'}
                      {group.counts.correcting ? ` (${group.counts.correcting} em correção)` : ''}
                      {group.counts.grave ? ` · ${group.counts.grave} grave${group.counts.grave === 1 ? '' : 's'}` : ''}
                      {group.counts.overdue ? ` · ${group.counts.overdue} vencida${group.counts.overdue === 1 ? '' : 's'}` : ''}
                      {inWeek ? ` · ${inWeek} na semana ${weekNumber(week)}` : ''}
                    </span>
                  </span>
                </summary>
                {group.via === 'outside' && (
                  <p className="border-t border-slate-100 px-3 py-1.5 text-[11px] text-amber-800">
                    “{group.fvsName}” não está em Empreiteiros e equipes desta obra: a linha sai com o nome do portal.{' '}
                    <Link className="text-link font-semibold" href={`${settingsHref}#portal-hub`}>
                      Cadastrar na obra
                    </Link>
                  </p>
                )}
                {group.via === 'name' && (
                  <p className="border-t border-slate-100 px-3 py-1.5 text-[11px] text-slate-600">
                    Achado só pelo nome: confira e ligue ao portal para não depender da grafia.{' '}
                    <Link className="text-link font-semibold" href={`${settingsHref}#portal-hub`}>
                      Ligar ao portal
                    </Link>
                  </p>
                )}
                {noContractor && (
                  <p className="border-t border-slate-100 px-3 py-1.5 text-[11px] text-slate-500">
                    NC sem empreiteiro na FVS não pode ser levada: o responsável é da ATR, foi digitado sem cadastro ou não foi definido.
                    Escolha o empreiteiro responsável na FVS.
                  </p>
                )}
                {!noContractor && teams.length > 1 && (
                  <label className="flex items-center gap-2 border-t border-slate-100 px-3 py-1.5 text-[11px] font-semibold text-slate-600">
                    Equipe
                    <select
                      className="field max-w-56 py-0.5 text-[11px]"
                      value={teamChoice[group.key] ?? ''}
                      onChange={e => setTeamChoice(current => ({ ...current, [group.key]: e.target.value }))}
                    >
                      <option value="">(sem equipe)</option>
                      {teams.map(team => (
                        <option key={team.id} value={team.id}>
                          {team.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <ul className="divide-y divide-slate-100 border-t border-slate-100">
                  {visible.map(item => {
                    const mark = ncScheduleLabel(schedule.get(item.id), weekNumber);
                    const can = takable(item, group) && !createHint;
                    const overdue = ncOverdue(item, today);
                    return (
                      <li
                        key={item.id}
                        className="flex items-start gap-2 px-3 py-2 text-xs"
                        onContextMenu={event => menu.open(event, () => ncMenu(item, group))}
                      >
                        <input
                          type="checkbox"
                          className="accent-primary mt-0.5"
                          checked={selected.has(item.id)}
                          disabled={!can}
                          aria-label={`Marcar a NC ${item.numero ?? ''}`}
                          onChange={e => toggle(item.id, e.target.checked)}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-bold text-slate-900">NC {item.numero ?? '—'}</span>
                            {ncSeverityLabel(item.severidade) && (
                              <span
                                className={`rounded-full border px-1.5 py-px text-[10px] font-semibold ${
                                  item.severidade === 'grave'
                                    ? 'border-danger-ring bg-danger-soft text-rose-800'
                                    : 'border-slate-200 bg-slate-50 text-slate-600'
                                }`}
                              >
                                {ncSeverityLabel(item.severidade)}
                              </span>
                            )}
                            {item.status === 'em_correcao' && (
                              <span className="border-warning-ring bg-warning-soft text-warning rounded-full border px-1.5 py-px text-[10px] font-semibold">
                                em correção
                              </span>
                            )}
                            {item.local && <span className="text-slate-600">{item.local}</span>}
                            {item.servico && <span className="text-slate-500">· {item.servico}</span>}
                          </span>
                          <span className="block text-slate-700">{item.descricao}</span>
                          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                            {item.dataPrazo && (
                              <span className={overdue ? 'font-semibold text-rose-700' : ''}>
                                prazo {dayMonth(item.dataPrazo)}
                                {overdue ? ' (vencida)' : ''}
                              </span>
                            )}
                            {item.dataAbertura && <span>aberta em {dayMonth(item.dataAbertura)}</span>}
                            {item.otherResponsible && <span>responsável: {item.otherResponsible}</span>}
                            {mark && (
                              <span className={`rounded-full border px-1.5 py-px text-[10px] font-semibold ${SCHEDULE_TONE[mark.tone]}`}>
                                {mark.label}
                              </span>
                            )}
                          </span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </details>
            );
          })}
      </div>

      {response?.available && openNcs.length > 0 && (
        <footer className="flex flex-wrap items-end gap-2 border-t border-slate-200 px-4 py-3 text-xs">
          <label className="flex flex-col gap-0.5 font-semibold text-slate-600">
            Início
            <input
              type="date"
              className="field py-1 text-xs"
              value={startDate || monday}
              min={monday}
              max={saturday}
              onChange={e => setStartDate(e.target.value && e.target.value !== monday ? e.target.value : '')}
            />
          </label>
          <button
            type="button"
            className="button ml-auto px-3 py-1.5 text-xs"
            disabled={!total || !!createHint || saving}
            title={createHint || undefined}
            onClick={() => void create()}
          >
            {saving ? 'Gravando…' : `Levar ${total || ''}${total ? ' ' : ''}para a semana ${weekNumber(week)}`}
          </button>
          {createHint && <p className="w-full text-[11px] text-slate-500">{createHint}</p>}
          {!createHint && (
            <p className="w-full text-[11px] text-slate-500">
              Cada NC vira uma linha da semana, com a empresa do cadastro e o término no prazo da NC quando ele cai na semana. Quem encerra
              a NC é a FVS.
            </p>
          )}
        </footer>
      )}
    </aside>
  );
}

const VIA_BADGE: Record<ContractorVia, { label: string; title: string; className: string }> = {
  portal: {
    label: 'pelo portal',
    title: 'Empresa ligada a este empreiteiro do Hub em Configurações da obra',
    className: 'bg-success-soft text-emerald-800',
  },
  name: {
    label: 'pelo nome',
    title: 'Empresa achada pelo nome; ainda não ligada ao Hub',
    className: 'bg-warning-soft text-amber-900',
  },
  outside: { label: 'fora do cadastro', title: 'Empreiteiro sem empresa no cadastro da obra', className: 'bg-danger-soft text-rose-800' },
};

/** Como a empresa do grupo foi achada (regra B2 do modelo "Empreiteiros ligados ao portal"). */
function ViaBadge({ via }: { via: ContractorVia }) {
  const badge = VIA_BADGE[via];
  return (
    <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${badge.className}`} title={badge.title}>
      {badge.label}
    </span>
  );
}
