'use client';
import Link from 'next/link';
import { useCallback, useEffect, useId, useState } from 'react';
import { CalendarDays, ChevronDown, Plus, TriangleAlert } from 'lucide-react';
import { CONTRACT_STEP_LABELS, SUPPLY_KIND_LABELS, SUPPLY_KIND_TAGS, SUPPLY_SITUATION_LABELS, type SupplyCatalog } from '@/domain/supply';
import {
  errorText,
  fetchSupplyCatalog,
  fetchSupplyWork,
  saveActivityExclusion,
  saveRecipeException,
  saveServiceStandards,
} from '@/modules/suprimentos/api';
import { useToast } from '@/modules/layout/toast';
import { formatDate } from '@/shared/format';
import {
  activityGroups,
  activityItemLines,
  activityLabel,
  addableItems,
  exceptionCommand,
  KIND_TONE,
  missingByStage,
  missingItemChips,
  NO_LINK,
  OUTSIDE,
  serviceStandard,
  showStandardsWarning,
  SITUATION_TONE,
  standardsCommand,
  warningSummary,
  type ActivityOption,
  type SupplyWorkData,
} from './supply-standards-model';

/** O cronograma de suprimentos na Linha de Balanço (15/12/2026, modelo aprovado "Cronograma de suprimentos"; pedido
 * do usuário para o Bioma: "Gere um aviso na linha de balanço do Bioma falando que falta essas coisas"):
 *
 * - `SupplyStandardsWarning`: o aviso "Faltam atividades do macrofluxo padrão" acima dos indicadores (D6), fechado
 *   por padrão, com o que falta por etapa, os insumos que ficam sem data e "Não se aplica nesta obra".
 * - `ServiceSupplySection`: a aba "Suprimentos" do painel do bloco (regras 3 e 7), no lugar dos "Pacotes de compra"
 *   da central de 09/12: a atividade padrão do serviço, os insumos dela nesta obra com a contratação de cada um e as
 *   exceções da obra.
 * - `useSupplyCatalog`: o catálogo para o campo "Atividade padrão" do editor de fluxo (regra 4).
 *
 * Tudo lê e grava em /api/suprimentos (`src/modules/suprimentos/api.ts`). Sem acesso (403), sem a migração 0078
 * (`available: false`) ou com falha na leitura, nada disso aparece e a Linha de Balanço segue igual. As gravações
 * são na hora (fora do OK do painel) e cada uma relê a obra. */

export type SupplyWorkState = { status: 'loading' } | { status: 'hidden' } | { status: 'ready'; data: SupplyWorkData };

/** O de-para, o aviso e as contratações da obra. Lê ao abrir, quando a janela volta ao foco, depois de cada gravação
 * daqui e, com `refreshToken`, 1,5 s depois de cada gravação da Linha de Balanço (as datas das compras saem dos
 * blocos). Falha na releitura não apaga o que já está na tela. */
export function useSupplyWork(workId: string, enabled = true, refreshToken = 0) {
  const [state, setState] = useState<SupplyWorkState>({ status: 'loading' });
  const load = useCallback(async () => {
    if (!enabled) return;
    try {
      const response = await fetchSupplyWork(workId);
      setState(response.available ? { status: 'ready', data: response } : { status: 'hidden' });
    } catch {
      setState(previous => (previous.status === 'ready' ? previous : { status: 'hidden' }));
    }
  }, [enabled, workId]);
  useEffect(() => {
    if (!enabled) return;
    // Lê fora do corpo do efeito, como as outras telas com leitura própria.
    const first = setTimeout(() => void load(), 0);
    const onVisible = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(first);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, load]);
  useEffect(() => {
    if (!enabled || !refreshToken) return;
    const later = setTimeout(() => void load(), 1500);
    return () => clearTimeout(later);
  }, [enabled, refreshToken, load]);
  return { state, reload: load };
}
export type SupplyWorkHook = ReturnType<typeof useSupplyWork>;

/** O catálogo do macrofluxo padrão para o editor de fluxo; ausente sem acesso, sem a migração ou com falha. */
export function useSupplyCatalog(enabled = true): SupplyCatalog | undefined {
  const [catalog, setCatalog] = useState<SupplyCatalog>();
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    fetchSupplyCatalog()
      .then(response => {
        if (alive && response.available) setCatalog(response.catalog);
      })
      .catch(() => {
        // Sem o catálogo o campo "Atividade padrão" não aparece; o editor segue igual.
      });
    return () => {
      alive = false;
    };
  }, [enabled]);
  return catalog;
}

const CHIP = 'inline-flex max-w-full items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-4 ring-1 ring-inset';
const FAIL = 'Falha na comunicação com o servidor.';

/** A lista de atividades padrão com grupos por etapa (editor de fluxo e painel do bloco). */
export function ActivityOptions({ groups, orphan }: { groups: { stage: string; options: ActivityOption[] }[]; orphan?: ActivityOption }) {
  return (
    <>
      {orphan && <option value={orphan.id}>{orphan.label}</option>}
      {groups.map(group => (
        <optgroup key={group.stage} label={group.stage}>
          {group.options.map(option => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
}

// ─── Aviso da Linha de Balanço ──────────────────────────────────────────────────

export function SupplyStandardsWarning({
  supply,
  workId,
  readOnly,
  onOpenCalendar,
}: {
  supply: SupplyWorkHook;
  workId: string;
  /** Consulta: o aviso aparece, sem "Não se aplica". */
  readOnly: boolean;
  /** Abre o calendário da obra (o mesmo botão "Calendário" da barra). */
  onOpenCalendar?: () => void;
}) {
  const { toast } = useToast();
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string>();
  const { state } = supply;
  if (state.status !== 'ready') return null;
  const { data } = state;
  const status = data.work.status;
  if (!showStandardsWarning(status)) return null;
  const canEdit = data.canEditWork && !readOnly;
  const groups = missingByStage(status, data.catalog.activities);

  const setExcluded = async (activityId: string, excluded: boolean) => {
    setBusy(activityId);
    try {
      await saveActivityExclusion({ workId, activityId, excluded });
      await supply.reload();
    } catch (error) {
      toast({
        title: excluded ? 'Não foi possível marcar “não se aplica”' : 'Não foi possível voltar a atividade',
        description: errorText(error, FAIL),
        tone: 'danger',
      });
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <section
      data-tour="lob-aviso-macrofluxo"
      aria-label="Macrofluxo padrão nesta Linha de Balanço"
      className="rounded-lg border border-warning-ring bg-warning-soft px-4 py-3 text-sm text-amber-900"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(v => !v)}
        className="flex w-full items-start gap-2 text-left"
      >
        <TriangleAlert size={16} aria-hidden className="mt-0.5 shrink-0" />
        <span className="min-w-0 flex-1 font-semibold leading-6">{warningSummary(data)}</span>
        <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-xs font-semibold underline-offset-4 hover:underline">
          <span className="hidden sm:inline">{open ? 'Fechar' : 'Ver o que falta'}</span>
          <ChevronDown size={15} aria-hidden className={`transition-transform ${open ? 'rotate-180' : ''}`} />
        </span>
      </button>
      {open && (
        <div id={panelId} className="mt-3 grid gap-3">
          {status.missing.length > 0 && (
            <p className="text-xs leading-5">
              Pelo macrofluxo padrão, estas atividades não estão nesta Linha de Balanço, ou estão sem blocos lançados. Sem elas, as compras
              que dependem delas ficam sem data no cronograma de suprimentos. Elas entram depois como fluxos padrão novos (Equipamentos,
              Prumadas e Acabamentos finais); cada equipamento é uma linha própria, no local “Equipamentos”.
              {canEdit && ' O que não faz parte desta obra, marque “Não se aplica nesta obra”.'}
            </p>
          )}
          {groups.map(group => (
            <div key={group.stage}>
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-amber-900/80">
                {group.stage} <span className="font-semibold tabular-nums">({group.activities.length})</span>
              </h4>
              <ul className="mt-1 divide-y divide-amber-200/70 overflow-hidden rounded-lg border border-amber-200 bg-white/80">
                {group.activities.map(activity => {
                  const chips = missingItemChips(activity, data.rows);
                  return (
                    <li key={activity.activityId} className="flex flex-wrap items-start gap-x-3 gap-y-1.5 px-3 py-2 text-xs text-slate-700">
                      <div className="min-w-0 flex-1 basis-56">
                        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                          {activity.code && <span className="font-mono text-[11px] font-semibold text-slate-500">{activity.code}</span>}
                          <span className="min-w-0 break-words font-semibold text-slate-800">{activity.name}</span>
                          <span className={`${CHIP} bg-white text-slate-600 ring-slate-300`}>
                            {activity.reason === 'sem_servico' ? 'sem serviço' : 'serviço sem blocos lançados'}
                          </span>
                        </p>
                        {chips.length ? (
                          <ul className="mt-1 flex flex-wrap gap-1" aria-label={`Insumos que ${activity.name} daria data`}>
                            {chips.map(chip => (
                              <li
                                key={chip.itemId}
                                className={`${CHIP} ${chip.undated ? KIND_TONE[chip.kind] : 'bg-slate-50 font-medium text-slate-500 ring-slate-200'}`}
                                title={
                                  chip.undated
                                    ? `${SUPPLY_KIND_LABELS[chip.kind]} sem data no cronograma: nenhuma atividade da obra que leva este insumo tem bloco lançado`
                                    : `${SUPPLY_KIND_LABELS[chip.kind]}: já tem data por outra atividade da obra`
                                }
                              >
                                <b>{SUPPLY_KIND_TAGS[chip.kind]}</b>
                                <span className="break-words">{chip.itemName}</span>
                                {chip.undated && <span className="sr-only"> (sem data)</span>}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-0.5 text-slate-500">Nenhum insumo cadastrado para esta atividade.</p>
                        )}
                      </div>
                      {canEdit && (
                        <button
                          type="button"
                          className="button-ghost shrink-0 px-2 py-1 text-xs"
                          disabled={!!busy}
                          title="Tira a atividade deste aviso e as compras dela do cronograma desta obra"
                          onClick={() => void setExcluded(activity.activityId, true)}
                        >
                          {busy === activity.activityId ? 'Gravando…' : 'Não se aplica nesta obra'}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          {status.excluded.length > 0 && (
            <div>
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-amber-900/80">
                Não se aplicam nesta obra <span className="font-semibold tabular-nums">({status.excluded.length})</span>
              </h4>
              <ul className="mt-1 flex flex-wrap gap-1.5">
                {status.excluded.map(activity => (
                  <li
                    key={activity.activityId}
                    className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-amber-200 bg-white/80 px-2 py-1 text-xs text-slate-600"
                  >
                    <span className="min-w-0 break-words">
                      {activity.code && <span className="font-mono text-[11px] text-slate-500">{activity.code} </span>}
                      {activity.name}
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        className="text-link shrink-0 text-xs disabled:opacity-50"
                        disabled={!!busy}
                        onClick={() => void setExcluded(activity.activityId, false)}
                      >
                        {busy === activity.activityId ? 'Gravando…' : 'Voltar a valer'}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {status.unmappedServices > 0 && (
            <p className="text-xs leading-5">
              <b className="tabular-nums">
                {status.unmappedServices === 1 ? '1 serviço' : `${status.unmappedServices} serviços`} sem ligação ao macrofluxo padrão
              </b>{' '}
              — ligar em{' '}
              <Link href="/configuracoes#macrofluxo" className="text-link">
                Configurações › Macrofluxo padrão
              </Link>{' '}
              ou no painel do bloco, aba Suprimentos.
            </p>
          )}
          {status.calendarMissing && (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-5">
              <span>
                <b>Obra sem calendário cadastrado:</b> a conta das compras usa segunda a sexta, sem feriados.
              </span>
              {onOpenCalendar && !readOnly && (
                <button type="button" className="text-link inline-flex items-center gap-1 text-xs" onClick={onOpenCalendar}>
                  <CalendarDays size={13} aria-hidden /> Cadastrar o calendário
                </button>
              )}
            </p>
          )}
          <p className="text-[11px] leading-4 text-amber-900/70">
            As datas de cada compra estão no cronograma de suprimentos (Dashboard geral › Suprimentos).
          </p>
        </div>
      )}
    </section>
  );
}

// ─── Aba "Suprimentos" do painel do bloco ───────────────────────────────────────

export function ServiceSupplySection({
  supply,
  workId,
  service,
  readOnly,
}: {
  supply: SupplyWorkHook;
  workId: string;
  service: { id: string; name: string };
  /** Consulta: tudo à vista, nada se grava. */
  readOnly: boolean;
}) {
  const { toast } = useToast();
  const uid = useId();
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState('');
  /** A escolha a caminho do servidor: o campo mostra o novo valor até a obra ser relida. */
  const [picked, setPicked] = useState<string>();
  const { state } = supply;
  if (state.status !== 'ready') return null;
  const { data } = state;
  const canEdit = data.canEditWork && !readOnly;
  const view = serviceStandard(data, service);
  const chosen = view.value !== NO_LINK && view.value !== OUTSIDE ? view.value : undefined;
  const { groups, orphan } = activityGroups(data.catalog.activities, chosen);
  const lines = view.activity ? activityItemLines(data, view.activity.id, service.id) : [];
  const addable = view.activity ? addableItems(data.catalog, lines) : [];
  const carried = lines.filter(l => l.mode !== 'removed').length;
  const fieldLabel = 'block text-xs font-bold text-slate-700';

  /** Toda gravação passa aqui: ocupado enquanto espera, relê a obra, erro vira aviso com a mensagem do servidor. */
  const send = async (task: () => Promise<unknown>, failTitle: string) => {
    setBusy(true);
    try {
      await task();
      await supply.reload();
      return true;
    } catch (error) {
      toast({ title: failTitle, description: errorText(error, FAIL), tone: 'danger' });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const link = async (value: string) => {
    setPicked(value);
    await send(() => saveServiceStandards(standardsCommand(workId, service.name, value)), 'Não foi possível ligar o serviço');
    setPicked(undefined);
  };
  const except = (itemId: string, mode: 'add' | 'remove' | null) =>
    view.activity
      ? send(
          () => saveRecipeException(exceptionCommand(workId, view.activity!.id, itemId, mode)),
          'Não foi possível gravar a exceção desta obra',
        )
      : Promise.resolve(false);

  return (
    <div data-tour="lob-bloco-suprimentos" className="grid gap-4">
      <p className="text-xs text-slate-500">
        Do serviço {service.name}, em todos os locais. {canEdit ? 'Grava na hora, fora do OK.' : 'Só para ver.'}
      </p>

      <div>
        {canEdit ? (
          <label htmlFor={`${uid}-atividade`} className={fieldLabel}>
            Atividade do macrofluxo padrão
          </label>
        ) : (
          <p className={fieldLabel}>Atividade do macrofluxo padrão</p>
        )}
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          {canEdit ? (
            <select
              id={`${uid}-atividade`}
              className="field min-w-0 flex-1 basis-60 py-1.5"
              value={picked ?? view.value}
              disabled={busy}
              onChange={event => void link(event.target.value)}
            >
              <option value={NO_LINK}>— sem ligação</option>
              <option value={OUTSIDE}>Fora do padrão</option>
              <ActivityOptions groups={groups} orphan={orphan} />
            </select>
          ) : (
            <p className="min-w-0 flex-1 text-sm font-semibold text-slate-800">
              {view.activity ? activityLabel(view.activity) : view.value === OUTSIDE ? 'Fora do padrão' : '— sem ligação'}
            </p>
          )}
          <span className={`${CHIP} bg-slate-50 text-slate-600 ring-slate-200`}>{view.sourceLabel}</span>
        </div>
        {view.suggestion && (
          <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-slate-600">
            <span>
              Sugestão pelo nome: <b className="text-slate-800">{activityLabel(view.suggestion)}</b>. Só vale depois de confirmada.
            </span>
            {canEdit && (
              <button type="button" className="text-link text-xs" disabled={busy} onClick={() => void link(view.suggestion!.id)}>
                Confirmar
              </button>
            )}
          </p>
        )}
        {view.resolved?.source === 'fluxo' && (
          <p className="mt-1 text-[11px] text-slate-400">
            Ligado pelo fluxo lançado nesta obra. Escolher outra atividade grava a ligação só nesta obra.
          </p>
        )}
      </div>

      {view.excluded && view.activity && (
        <p role="status" className="callout callout-warning flex flex-wrap items-center gap-x-3 gap-y-1 text-xs leading-5">
          <span className="min-w-0 flex-1">
            Esta atividade está marcada como “não se aplica nesta obra”: os insumos dela ficam fora do cronograma de suprimentos.
          </span>
          {canEdit && (
            <button
              type="button"
              className="button-ghost shrink-0 px-2 py-1 text-xs"
              disabled={busy}
              onClick={() =>
                void send(
                  () => saveActivityExclusion({ workId, activityId: view.activity!.id, excluded: false }),
                  'Não foi possível voltar a atividade',
                )
              }
            >
              Voltar a valer
            </button>
          )}
        </p>
      )}

      {view.activity ? (
        <div>
          <p className={fieldLabel}>
            Insumos desta atividade nesta obra <span className="font-normal tabular-nums text-slate-500">({carried})</span>
          </p>
          {lines.length ? (
            <ul className="mt-1.5 space-y-1.5">
              {lines.map(line => {
                const row = line.row;
                return (
                  <li key={line.itemId} className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`${CHIP} ${KIND_TONE[line.kind]}`} title={SUPPLY_KIND_LABELS[line.kind]}>
                        {SUPPLY_KIND_TAGS[line.kind]}
                      </span>
                      <span
                        className={`min-w-0 break-words font-semibold ${line.mode === 'removed' ? 'text-slate-400 line-through' : 'text-slate-800'}`}
                      >
                        {line.name}
                      </span>
                      {line.mode === 'added' && (
                        <span className={`${CHIP} bg-primary-soft text-primary-ink ring-primary-ring`}>só nesta obra</span>
                      )}
                      {line.mode === 'removed' && (
                        <span className={`${CHIP} bg-white text-slate-500 ring-slate-300`}>tirado nesta obra</span>
                      )}
                      {canEdit && (
                        <button
                          type="button"
                          className="text-link ml-auto text-xs disabled:opacity-50"
                          disabled={busy}
                          title={
                            line.mode === 'recipe'
                              ? 'O insumo continua na atividade nas outras obras'
                              : 'Volta ao que o cadastro da atividade diz para todas as obras'
                          }
                          onClick={() => void except(line.itemId, line.mode === 'recipe' ? 'remove' : null)}
                        >
                          {line.mode === 'recipe' ? 'Tirar desta obra' : line.mode === 'added' ? 'Tirar' : 'Voltar a levar'}
                        </button>
                      )}
                    </div>
                    {row && (
                      <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums text-slate-600">
                        <span className={`${CHIP} ${SITUATION_TONE[row.situation]}`}>{SUPPLY_SITUATION_LABELS[row.situation]}</span>
                        {row.start ? (
                          <span>
                            começar até <b className="text-slate-800">{formatDate(row.start)}</b>
                          </span>
                        ) : (
                          <span>nenhum serviço da atividade tem bloco lançado</span>
                        )}
                        <span>· etapa: {CONTRACT_STEP_LABELS[row.step]}</span>
                        {row.front && <span>· frente {row.front}</span>}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-1 text-xs text-slate-500">Nenhum insumo cadastrado para esta atividade.</p>
          )}
          {canEdit && addable.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <label htmlFor={`${uid}-acrescentar`} className="sr-only">
                Acrescentar insumo só nesta obra
              </label>
              <select
                id={`${uid}-acrescentar`}
                className="field min-w-0 flex-1 basis-56 py-1 text-xs"
                value={adding}
                disabled={busy}
                onChange={event => setAdding(event.target.value)}
              >
                <option value="">Acrescentar insumo só nesta obra…</option>
                {addable.map(item => (
                  <option key={item.id} value={item.id}>
                    {SUPPLY_KIND_TAGS[item.kind]} · {item.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="button-ghost px-2 py-1 text-xs"
                disabled={busy || !adding}
                onClick={async () => {
                  if (adding && (await except(adding, 'add'))) setAdding('');
                }}
              >
                <Plus size={13} aria-hidden /> Acrescentar
              </button>
            </div>
          )}
          <p className="mt-2 text-[11px] leading-4 text-slate-400">
            Os insumos de cada atividade valem para todas as obras; aqui só se acrescenta ou tira um insumo nesta obra. A compra começa pelo
            primeiro bloco dos serviços ligados à atividade, menos a antecedência, no calendário da obra. A etapa de cada compra é
            registrada no cronograma de suprimentos (Dashboard geral › Suprimentos).
          </p>
        </div>
      ) : (
        <p className="text-xs leading-5 text-slate-500">
          {view.value === OUTSIDE
            ? 'Fora do padrão: este serviço não leva compra para o cronograma de suprimentos.'
            : 'Sem ligação: ligue o serviço a uma atividade padrão para as compras dele entrarem no cronograma de suprimentos.'}
        </p>
      )}
    </div>
  );
}
