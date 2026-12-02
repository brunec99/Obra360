'use client';
import { useState } from 'react';
import { Ban, ChevronDown, CircleAlert, ClipboardCheck, Plus, Undo2 } from 'lucide-react';
import {
  FREQUENCY_LABEL,
  SKIP_PERIOD,
  doneLocations,
  formatChecklistDay,
  monthlyValidUntil,
  nonConformities,
  openNonConformities,
  operatorLabel,
  pendingText,
  type ChecklistBoardRow,
  type ChecklistDue,
  type ChecklistRun,
} from '@/domain/equipment-checklist';
import { activeEmbargo } from '@/domain/checklist-streak';

/** "Checklists de hoje" (01/12/2026, pedido da equipe de SST: "deixar mais claro o que foi realizado no dia e o que
 * está pendente de ser feito, bem como opção de baixar o que não se aplica no dia; os demais sempre manter guardado
 * para consulta"). Lado a lado, o que falta e o que foi feito; embaixo, recolhidos, os que tiveram baixa ("não se
 * aplica") e as liberações, que não têm prazo. Quem registra marca vários pendentes e dá baixa de uma vez. O
 * histórico completo segue em "Últimas inspeções". */

const FREQUENCY_ORDER = { daily: 0, weekly: 1, monthly: 2, once: 3 } as const;
const byFrequencyThenName = (a: ChecklistDue, b: ChecklistDue) =>
  FREQUENCY_ORDER[a.model.frequency] - FREQUENCY_ORDER[b.model.frequency] ||
  a.equipment.name.localeCompare(b.equipment.name, 'pt-BR', { numeric: true }) ||
  a.model.name.localeCompare(b.model.name, 'pt-BR');
const dueKey = (due: ChecklistDue) => `${due.equipment.id}|${due.model.id}`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export interface TodayBoardProps {
  board: readonly ChecklistBoardRow[];
  /** Todas as inspeções carregadas: o embargo (3ª não conformidade seguida) é contado nelas. */
  runs: readonly ChecklistRun[];
  today: string;
  canEdit: boolean;
  busy: boolean;
  /** Equipamentos ativos sem nenhum checklist ligado ao QR. */
  withoutModel: number;
  /** Abre o formulário: `fresh` registra uma inspeção nova; sem ele, abre a mais recente do período. */
  onOpen: (due: ChecklistDue, fresh: boolean) => void;
  onSkip: (dues: ChecklistDue[]) => Promise<boolean>;
  onUndoSkip: (due: ChecklistDue) => void;
  onShowEquipment: () => void;
}

export function TodayBoard({
  board,
  runs,
  today,
  canEdit,
  busy,
  withoutModel,
  onOpen,
  onSkip,
  onUndoSkip,
  onShowEquipment,
}: TodayBoardProps) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [showSkipped, setShowSkipped] = useState(false);
  const [showReleases, setShowReleases] = useState(false);

  const dues = board.flatMap(row => row.dues);
  const pending = dues.filter(d => d.status === 'pending').sort(byFrequencyThenName);
  const done = dues.filter(d => d.model.frequency !== 'once' && d.run);
  const doneToday = done.filter(d => d.run!.doneOn === today).sort(byOpenThenName);
  const doneBefore = done.filter(d => d.run!.doneOn !== today).sort(byOpenThenName);
  const skipped = dues.filter(d => d.status === 'skipped').sort(byFrequencyThenName);
  const releases = dues.filter(d => d.model.frequency === 'once').sort(byFrequencyThenName);
  const releasesDone = releases.filter(d => d.run).length;

  // A escolha só vale para o que segue pendente (o quadro muda depois de cada gravação).
  const chosen = pending.filter(d => selected.has(dueKey(d)));
  const allChosen = pending.length > 0 && chosen.length === pending.length;
  const toggle = (due: ChecklistDue) =>
    setSelected(current => {
      const next = new Set(current);
      if (next.has(dueKey(due))) next.delete(dueKey(due));
      else next.add(dueKey(due));
      return next;
    });
  const skip = async (list: ChecklistDue[]) => {
    if (await onSkip(list)) setSelected(new Set());
  };

  if (!dues.length)
    return (
      <p className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-500">
        Nenhum checklist ligado aos equipamentos ativos.{' '}
        <button type="button" className="text-link" onClick={onShowEquipment}>
          Ver equipamentos e QR
        </button>
      </p>
    );

  return (
    <div className="space-y-4">
      {withoutModel > 0 && (
        <p className="text-xs text-warning">
          {plural(withoutModel, 'equipamento ativo sem checklist ligado ao QR', 'equipamentos ativos sem checklist ligado ao QR')}.{' '}
          <button type="button" className="text-link" onClick={onShowEquipment}>
            Ver equipamentos
          </button>
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <section aria-labelledby="ck-today-pending" className="min-w-0 rounded-xl border border-amber-200 bg-amber-50/40">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 px-3 py-2.5">
            <h3 id="ck-today-pending" className="text-sm font-bold text-amber-900">
              A fazer <span className="font-normal">· {pending.length}</span>
            </h3>
            {canEdit && pending.length > 0 && (
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    className="size-4 accent-amber-600"
                    checked={allChosen}
                    onChange={() => setSelected(allChosen ? new Set() : new Set(pending.map(dueKey)))}
                  />
                  Marcar todos
                </label>
                <button
                  type="button"
                  className="button-ghost px-2.5 py-1.5 text-xs"
                  disabled={busy || !chosen.length}
                  onClick={() => skip(chosen)}
                >
                  <Ban size={13} aria-hidden />
                  Dar baixa: não se aplica{chosen.length ? ` (${chosen.length})` : ''}
                </button>
              </div>
            )}
          </header>
          {pending.length === 0 ? (
            <p className="flex items-center gap-2 px-3 py-4 text-sm text-emerald-800">
              <ClipboardCheck size={16} aria-hidden />
              Nada pendente: todos os checklists estão em dia.
            </p>
          ) : (
            <ul className="divide-y divide-amber-100">
              {pending.map(due => (
                <li key={dueKey(due)} className="flex items-start gap-3 px-3 py-2.5">
                  {canEdit && (
                    <input
                      type="checkbox"
                      className="mt-1 size-4 shrink-0 accent-amber-600"
                      aria-label={`Marcar ${due.model.name} de ${due.equipment.name} para dar baixa`}
                      checked={selected.has(dueKey(due))}
                      onChange={() => toggle(due)}
                    />
                  )}
                  <DueTitle due={due} />
                  {canEdit && (
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <button type="button" className="button px-3 py-1.5 text-xs" disabled={busy} onClick={() => onOpen(due, true)}>
                        Preencher
                      </button>
                      <button
                        type="button"
                        className="text-link inline-flex items-center gap-1 text-[11px]"
                        disabled={busy}
                        onClick={() => skip([due])}
                      >
                        <Ban size={11} aria-hidden />
                        Não se aplica {SKIP_PERIOD[due.model.frequency]}
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="ck-today-done" className="min-w-0 rounded-xl border border-emerald-200 bg-emerald-50/30">
          <header className="border-b border-emerald-200 px-3 py-2.5">
            <h3 id="ck-today-done" className="text-sm font-bold text-emerald-900">
              Realizados <span className="font-normal">· {done.length}</span>
            </h3>
          </header>
          {done.length === 0 ? (
            <p className="px-3 py-4 text-sm text-slate-500">Nenhuma inspeção valendo ainda.</p>
          ) : (
            <>
              <DoneGroup
                title="Hoje"
                empty="Nada feito hoje ainda."
                list={doneToday}
                runs={runs}
                today={today}
                canEdit={canEdit}
                busy={busy}
                onOpen={onOpen}
              />
              {doneBefore.length > 0 && (
                <DoneGroup
                  title="Em dia, feitos antes"
                  hint="semanais da semana e mensais dos últimos 30 dias"
                  list={doneBefore}
                  runs={runs}
                  today={today}
                  canEdit={canEdit}
                  busy={busy}
                  onOpen={onOpen}
                />
              )}
            </>
          )}
        </section>
      </div>

      {skipped.length > 0 && (
        <Collapsible
          open={showSkipped}
          onToggle={() => setShowSkipped(v => !v)}
          title="Baixa: não se aplica"
          count={skipped.length}
          hint="não contam como pendentes; se o equipamento for usado, preencha mesmo assim"
        >
          <ul className="divide-y divide-slate-100">
            {skipped.map(due => (
              <li key={dueKey(due)} className="flex items-start gap-3 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <DueName due={due} />
                  <p className="text-xs text-slate-500">
                    Não se aplica {SKIP_PERIOD[due.model.frequency]}
                    {due.skip?.note ? ` · ${due.skip.note}` : ''}
                    {due.skip ? ` · baixa em ${formatChecklistDay(due.skip.doneOn)}` : ''}
                  </p>
                </div>
                {canEdit && (
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <button type="button" className="button-ghost px-2.5 py-1 text-xs" disabled={busy} onClick={() => onOpen(due, true)}>
                      Preencher
                    </button>
                    <button
                      type="button"
                      className="text-link inline-flex items-center gap-1 text-[11px]"
                      disabled={busy}
                      onClick={() => onUndoSkip(due)}
                    >
                      <Undo2 size={11} aria-hidden />
                      Desfazer a baixa
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Collapsible>
      )}

      {releases.length > 0 && (
        <Collapsible
          open={showReleases}
          onToggle={() => setShowReleases(v => !v)}
          title="Liberações"
          count={releases.length}
          hint={`sem prazo: registre quando houver a situação · ${releasesDone} com registro`}
        >
          <ul className="divide-y divide-slate-100">
            {releases.map(due => {
              const nc = due.periodRuns.reduce((sum, run) => sum + openNonConformities(run), 0);
              return (
                <li key={dueKey(due)} className="flex items-start gap-3 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <DueName due={due} />
                    <p className={`text-xs ${nc ? 'text-danger' : 'text-slate-500'}`}>
                      {due.run
                        ? `Última em ${formatChecklistDay(due.run.doneOn)}${operatorLabel(due.run) ? ` por ${operatorLabel(due.run)}` : ''}${due.periodRuns.length > 1 ? ` · ${due.periodRuns.length} registros` : ''}${nc ? ` · ${plural(nc, 'não conformidade sem tratativa', 'não conformidades sem tratativa')}` : ''}`
                        : 'Nenhuma registrada. Sem prazo.'}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {due.run && (
                      <button type="button" className="text-link text-xs" onClick={() => onOpen(due, false)}>
                        Abrir a última
                      </button>
                    )}
                    {canEdit && (
                      <button type="button" className="button-ghost px-2.5 py-1 text-xs" disabled={busy} onClick={() => onOpen(due, true)}>
                        <Plus size={13} aria-hidden />
                        {due.run ? 'Nova liberação' : 'Registrar liberação'}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </Collapsible>
      )}
    </div>
  );
}

/** Não conformidade sem tratativa primeiro; depois equipamento e checklist. */
function byOpenThenName(a: ChecklistDue, b: ChecklistDue) {
  const open = (due: ChecklistDue) => (due.status === 'nonconforming' ? 0 : 1);
  return open(a) - open(b) || byFrequencyThenName(a, b);
}

function DueName({ due }: { due: ChecklistDue }) {
  return (
    <p className="text-sm font-semibold text-slate-900">
      {due.equipment.name}
      <span className="font-normal text-slate-500">
        {' '}
        · {FREQUENCY_LABEL[due.model.frequency]} · {due.model.name}
      </span>
    </p>
  );
}

function DueTitle({ due }: { due: ChecklistDue }) {
  const last = due.lastDoneOn && due.model.frequency !== 'monthly' ? ` · último em ${formatChecklistDay(due.lastDoneOn)}` : '';
  const lastMonthly = due.lastDoneOn && due.model.frequency === 'monthly' ? ` (último em ${formatChecklistDay(due.lastDoneOn)})` : '';
  return (
    <div className="min-w-0 flex-1">
      <DueName due={due} />
      <p className={`text-xs ${due.model.frequency === 'monthly' && due.lastDoneOn ? 'font-semibold text-danger' : 'text-amber-800'}`}>
        {pendingText(due.model.frequency, due.lastDoneOn)}
        {lastMonthly}
        {last}
        {due.model.asksLocation ? ' · pede o nº do equipamento ou o pavimento' : ''}
      </p>
    </div>
  );
}

function DoneGroup({
  title,
  hint,
  empty,
  list,
  runs,
  today,
  canEdit,
  busy,
  onOpen,
}: {
  title: string;
  hint?: string;
  empty?: string;
  list: ChecklistDue[];
  runs: readonly ChecklistRun[];
  today: string;
  canEdit: boolean;
  busy: boolean;
  onOpen: (due: ChecklistDue, fresh: boolean) => void;
}) {
  return (
    <div>
      <p className="bg-white/60 px-3 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wider text-emerald-900">
        {title} · {list.length}
        {hint && <span className="ml-1 font-normal normal-case tracking-normal text-slate-500">({hint})</span>}
      </p>
      {list.length === 0 ? (
        <p className="px-3 pb-3 text-xs text-slate-500">{empty}</p>
      ) : (
        <ul className="divide-y divide-emerald-100">
          {list.map(due => (
            <DoneRow key={dueKey(due)} due={due} runs={runs} today={today} canEdit={canEdit} busy={busy} onOpen={onOpen} />
          ))}
        </ul>
      )}
    </div>
  );
}

function DoneRow({
  due,
  runs,
  today,
  canEdit,
  busy,
  onOpen,
}: {
  due: ChecklistDue;
  runs: readonly ChecklistRun[];
  today: string;
  canEdit: boolean;
  busy: boolean;
  onOpen: (due: ChecklistDue, fresh: boolean) => void;
}) {
  const run = due.run!;
  const nc = due.periodRuns.reduce((sum, r) => sum + nonConformities(r), 0);
  const open = due.periodRuns.reduce((sum, r) => sum + openNonConformities(r), 0);
  const places = due.model.asksLocation ? doneLocations(due.periodRuns) : [];
  const embargo = activeEmbargo(runs, due.equipment.id, due.model.id);
  const when = run.doneOn === today ? `hoje, ${timeOf(run.createdAt)}` : `em ${formatChecklistDay(run.doneOn)}`;
  const who = operatorLabel(run);
  const state = !nc
    ? { text: 'Conforme', tone: 'text-success' }
    : open
      ? { text: `${plural(nc, 'não conforme', 'não conformes')}${open < nc ? ` (${open} sem tratativa)` : ''}`, tone: 'text-danger' }
      : { text: `${plural(nc, 'não conforme', 'não conformes')}, ${nc === 1 ? 'tratada' : 'tratadas'} pelo TST`, tone: 'text-sky-800' };
  return (
    <li className="flex items-start gap-3 px-3 py-2.5">
      <div className="min-w-0 flex-1">
        <DueName due={due} />
        <p className="text-xs text-slate-600">
          <strong className={state.tone}>{state.text}</strong> · feito {when}
          {who ? ` por ${who}` : ''}
          {due.periodRuns.length > 1 && !places.length ? ` · ${due.periodRuns.length} inspeções` : ''}
          {places.length ? ` · ${places.join(', ')}` : ''}
          {due.model.frequency === 'monthly' ? ` · vale até ${formatChecklistDay(monthlyValidUntil(run.doneOn))}` : ''}
        </p>
        {embargo.map(spot => (
          <p
            key={spot.location}
            className="mt-1 inline-flex items-start gap-1 rounded-md bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-900"
          >
            <CircleAlert size={13} className="mt-px shrink-0" aria-hidden />
            Embargo{spot.location ? ` (${spot.location})` : ''}:{' '}
            {spot.items.map(item => `“${item.text}” não conforme ${item.streak} vezes seguidas`).join('; ')}
          </p>
        ))}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <button type="button" className="text-link text-xs" onClick={() => onOpen(due, false)}>
          {nc && canEdit ? 'Abrir e tratar' : 'Abrir'}
        </button>
        {canEdit && (
          <button type="button" className="text-link text-[11px] text-slate-600" disabled={busy} onClick={() => onOpen(due, true)}>
            {places.length ? 'Outro local' : 'Registrar outra'}
          </button>
        )}
      </div>
    </li>
  );
}

function Collapsible({
  open,
  onToggle,
  title,
  count,
  hint,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  title: string;
  count: number;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-slate-50/60">
      <h3 className="text-sm font-bold text-slate-800">
        <button type="button" className="flex w-full items-center gap-2 px-3 py-2.5 text-left" aria-expanded={open} onClick={onToggle}>
          <ChevronDown size={16} aria-hidden className={`shrink-0 text-slate-500 transition-transform ${open ? '' : '-rotate-90'}`} />
          {title} <span className="font-normal text-slate-500">· {count}</span>
          <span className="hidden text-xs font-normal text-slate-500 sm:inline">— {hint}</span>
        </button>
      </h3>
      {open && <div className="border-t border-slate-200 bg-white">{children}</div>}
    </section>
  );
}
