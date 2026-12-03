'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { LOB_LIMITS, activityFinish, nextWorkday, type LobData, type LocalDate } from '@/domain/lob';
import { formatDate } from '@/shared/format';
import { orderedLocals } from './lob-model';
import { PredecessorPicker } from './predecessor-picker';
import {
  NEW_SERVICE,
  effectiveStart,
  forcedStart,
  newActivityProblem,
  nextFreeColor,
  suggestedDuration,
  takenLocals,
  type NewActivityDraft,
} from './new-activity';

/* "Nova tarefa" da Linha de Balanço (02/12/2026, pedido do usuário: criar tarefas direto na tela do
 * planejamento, sem mexer no fluxo, para os pavimentos que não se repetem). Um bloco por vez: serviço
 * (da obra ou novo), local, início, duração e, se quiser, a predecessora. As regras ficam em `new-activity.ts`. */

export interface NewActivityInput {
  service: { id: string } | { name: string; color: string };
  localId: string;
  start: LocalDate;
  durationDays: number;
  predecessor?: { activityId: string; lagDays: number };
}

export interface NewActivityDialogProps {
  data: LobData;
  today: LocalDate;
  /** Local e data do ponto em que a pessoa deu duplo clique no gráfico, se veio de lá. */
  initialLocalId?: string;
  initialStart?: LocalDate;
  /** Grava; se rejeitar, a janela continua aberta com a mensagem. */
  onSubmit: (input: NewActivityInput) => Promise<void>;
  onClose: () => void;
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : 'Não foi possível criar a tarefa.');

export function NewActivityDialog({ data, today, initialLocalId, initialStart, onSubmit, onClose }: NewActivityDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const services = useMemo(
    () => [...data.services].sort((a, b) => a.orderIndex - b.orderIndex || a.name.localeCompare(b.name, 'pt-BR')),
    [data.services],
  );
  // De cima para baixo, como no gráfico (o último pavimento no alto).
  const locals = useMemo(() => orderedLocals(data.locals).reverse(), [data.locals]);
  const localName = useMemo(() => new Map(data.locals.map(l => [l.id, l.name])), [data.locals]);
  const serviceName = useMemo(() => new Map(data.services.map(s => [s.id, s.name])), [data.services]);

  const [draft, setDraft] = useState<NewActivityDraft>(() => ({
    serviceId: '',
    newName: '',
    newColor: nextFreeColor(data.services),
    localId: initialLocalId && data.locals.some(l => l.id === initialLocalId) ? initialLocalId : '',
    start: initialStart ?? nextWorkday(today, data.calendar),
    durationDays: 5,
    predecessorId: '',
    lagDays: 0,
  }));
  const [durationText, setDurationText] = useState('5');
  const [lagText, setLagText] = useState('0');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [tried, setTried] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  const update = (patch: Partial<NewActivityDraft>) => {
    setDraft(current => ({ ...current, ...patch }));
    setError('');
  };
  const chooseService = (serviceId: string) => {
    const duration = suggestedDuration(data.activities, serviceId);
    const taken = takenLocals(data.activities, serviceId);
    setDurationText(String(duration));
    // O local escolhido que já tem bloco desse serviço deixa de valer.
    update({ serviceId, durationDays: duration, ...(taken.has(draft.localId) ? { localId: '' } : {}) });
  };

  const taken = takenLocals(data.activities, draft.serviceId);
  const problem = newActivityProblem(data, draft);
  const start = effectiveStart(data, draft);
  const forced = forcedStart(data, draft);
  const finish = start && !problem ? activityFinish({ start, durationDays: draft.durationDays }, data.calendar) : undefined;
  const label = (a: { serviceId: string; localId: string }) =>
    `${serviceName.get(a.serviceId) ?? 'Serviço'} · ${localName.get(a.localId) ?? 'local'}`;
  const localOrder = useMemo(() => new Map(data.locals.map(l => [l.id, l.orderIndex])), [data.locals]);
  const serviceOrder = useMemo(() => new Map(data.services.map(s => [s.id, s.orderIndex])), [data.services]);
  const predecessorOptions = useMemo(
    () =>
      [...data.activities]
        .sort(
          (a, b) =>
            (localOrder.get(a.localId) ?? 0) - (localOrder.get(b.localId) ?? 0) ||
            (serviceOrder.get(a.serviceId) ?? 0) - (serviceOrder.get(b.serviceId) ?? 0),
        )
        .map(a => ({ id: a.id, label: `${serviceName.get(a.serviceId) ?? 'Serviço'} · ${localName.get(a.localId) ?? 'local'}` })),
    [data.activities, localOrder, serviceOrder, serviceName, localName],
  );
  const predecessor = data.activities.find(a => a.id === draft.predecessorId);

  async function submit() {
    setTried(true);
    if (problem || !start) return;
    setSaving(true);
    setError('');
    try {
      await onSubmit({
        service: draft.serviceId === NEW_SERVICE ? { name: draft.newName.trim(), color: draft.newColor } : { id: draft.serviceId },
        localId: draft.localId,
        start,
        durationDays: draft.durationDays,
        ...(draft.predecessorId ? { predecessor: { activityId: draft.predecessorId, lagDays: draft.lagDays } } : {}),
      });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }

  const row = 'grid grid-cols-[8rem_minmax(0,1fr)] items-baseline gap-3 py-2.5';
  const shownProblem = error || (tried ? problem : undefined);
  return (
    <dialog
      ref={ref}
      aria-labelledby="lob-new-activity-title"
      onCancel={e => {
        e.preventDefault();
        if (!saving) onClose();
      }}
      className="m-auto w-[min(95vw,46rem)] overflow-visible rounded-2xl border border-slate-200 bg-white p-0 shadow-xl backdrop:bg-slate-900/55"
    >
      <form
        className="flex flex-col"
        onSubmit={e => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0">
            <p className="eyebrow">Linha de Balanço</p>
            <h3 id="lob-new-activity-title" className="mt-1 text-base font-bold text-slate-900">
              Nova tarefa
            </h3>
            <p className="mt-0.5 text-xs leading-5 text-slate-500">
              Um bloco direto no gráfico, sem lançar fluxo: útil nos pavimentos que não se repetem.
            </p>
          </div>
          <button type="button" className="button-ghost shrink-0 px-2" onClick={onClose} disabled={saving} aria-label="Fechar sem criar">
            <X size={16} aria-hidden />
          </button>
        </div>

        {/* Sem rolagem própria (03/12/2026): a lista de predecessoras sai por cima da borda da janela em vez de
            ficar cortada; a janela é curta e cabe na tela. */}
        <div className="divide-y divide-slate-100 px-5 py-2 text-sm">
          <div className={row}>
            <label htmlFor="lob-new-service" className="font-semibold text-slate-700">
              Serviço
            </label>
            <div className="min-w-0">
              <select
                id="lob-new-service"
                className="field w-full"
                value={draft.serviceId}
                disabled={saving}
                onChange={e => chooseService(e.target.value)}
              >
                <option value="">Escolha o serviço…</option>
                {services.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
                <option value={NEW_SERVICE}>+ Novo serviço…</option>
              </select>
              {draft.serviceId === NEW_SERVICE && (
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Cor do serviço novo"
                    className="h-8 w-10 shrink-0 cursor-pointer rounded border border-slate-200 bg-white p-0.5"
                    value={draft.newColor}
                    disabled={saving}
                    onChange={e => update({ newColor: e.target.value })}
                  />
                  <input
                    type="text"
                    aria-label="Nome do serviço novo"
                    className="field min-w-0 flex-1"
                    placeholder="Nome do serviço (ex.: Impermeabilização da piscina)"
                    maxLength={LOB_LIMITS.name}
                    value={draft.newName}
                    disabled={saving}
                    autoFocus
                    onChange={e => update({ newName: e.target.value })}
                  />
                </div>
              )}
            </div>
          </div>

          <div className={row}>
            <label htmlFor="lob-new-local" className="font-semibold text-slate-700">
              Local
            </label>
            <div className="min-w-0">
              <select
                id="lob-new-local"
                className="field w-full"
                value={draft.localId}
                disabled={saving}
                onChange={e => update({ localId: e.target.value })}
              >
                <option value="">Escolha o local…</option>
                {locals.map(l => (
                  <option key={l.id} value={l.id} disabled={taken.has(l.id)}>
                    {l.name}
                    {taken.has(l.id) ? ' (já tem este serviço)' : ''}
                  </option>
                ))}
              </select>
              {!locals.length && <p className="mt-1 text-xs text-slate-500">A obra ainda não tem locais: cadastre-os em “Locais” antes.</p>}
            </div>
          </div>

          <div className={row}>
            <label htmlFor="lob-new-start" className="font-semibold text-slate-700">
              Início
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <input
                id="lob-new-start"
                type="date"
                className="field w-44"
                value={draft.start}
                disabled={saving}
                onChange={e => update({ start: e.target.value })}
              />
              <label className="flex items-center gap-2 text-slate-700">
                <span className="font-semibold">Duração</span>
                <input
                  type="number"
                  aria-label="Duração em dias úteis"
                  className="field w-20 text-right tabular-nums"
                  min={1}
                  max={LOB_LIMITS.durationDays}
                  value={durationText}
                  disabled={saving}
                  onChange={e => {
                    setDurationText(e.target.value);
                    update({ durationDays: Number(e.target.value) });
                  }}
                />
                <span className="text-xs text-slate-500">dias úteis</span>
              </label>
            </div>
          </div>

          <div className={row}>
            <label htmlFor="lob-new-predecessor" className="font-semibold text-slate-700">
              Predecessora
            </label>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <PredecessorPicker
                  id="lob-new-predecessor"
                  options={predecessorOptions}
                  value={draft.predecessorId}
                  disabled={saving}
                  onChange={id => update({ predecessorId: id })}
                />
                <label className="flex shrink-0 items-center gap-1.5 text-xs text-slate-600">
                  espera
                  <input
                    type="number"
                    aria-label="Espera depois da predecessora, em dias úteis"
                    className="field w-16 px-1.5 py-1 text-right text-xs tabular-nums"
                    min={-LOB_LIMITS.lagDays}
                    max={LOB_LIMITS.lagDays}
                    value={lagText}
                    disabled={saving || !draft.predecessorId}
                    onChange={e => {
                      setLagText(e.target.value);
                      update({ lagDays: Number(e.target.value) });
                    }}
                  />
                  d
                </label>
              </div>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                {predecessor
                  ? `Começa depois que ${label(predecessor)} terminar (término-início).`
                  : 'Opcional. Outras ligações se fazem depois, no painel do bloco.'}
              </p>
            </div>
          </div>

          <div className="py-3 text-xs leading-5 text-slate-600">
            {finish && start ? (
              <p>
                <span className="font-semibold text-slate-800">
                  {formatDate(start)} a {formatDate(finish)}
                </span>
                {forced
                  ? ` · a predecessora só deixa começar em ${formatDate(forced)}, então o início vai para essa data.`
                  : start !== draft.start
                    ? ` · ${formatDate(draft.start)} não é dia útil no calendário da obra; o bloco começa no dia útil seguinte.`
                    : ''}
              </p>
            ) : (
              <p>Escolha o serviço, o local, o início e a duração para ver as datas do bloco.</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 px-5 py-3">
          {shownProblem && (
            <p role="alert" className="mr-auto text-xs font-semibold text-danger">
              {shownProblem}
            </p>
          )}
          <button type="button" className="button-ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" className="button" disabled={saving || (tried && !!problem)}>
            {saving ? 'Criando…' : 'Criar tarefa'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
