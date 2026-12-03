'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { PlanDependency, PlanTask } from '@/domain/entities';
import { previewProjectStart, type WorkCalendar } from '@/domain/plan-schedule';
import { shortDay } from './non-working-days-dialog';

/* "Informações do projeto" do médio prazo (02/12/2026, pedido do Daniel no Blentt): como em Projeto ›
 * Informações sobre o projeto, do MS Project, a data de início vale para o cronograma inteiro. Toda tarefa
 * sem predecessora que ainda não começou passa a começar nela. Nada vai ao rascunho até "Aplicar", que
 * reagenda tudo de uma vez (um passo só no desfazer). */

const WEEKDAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const plural = (n: number, one: string, many: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

export interface ProjectInfoDialogProps {
  tasks: PlanTask[];
  links: PlanDependency[];
  calendar: WorkCalendar;
  today: string;
  /** Edição liberada; sem ela a janela só mostra. */
  canEdit: boolean;
  /** Grava a data nova (ou nenhuma) no calendário do rascunho e reagenda; devolve a mensagem de erro, se houver. */
  onApply: (projectStart?: string) => string | undefined;
  onClose: () => void;
}

export function ProjectInfoDialog({ tasks, links, calendar, today, canEdit, onApply, onClose }: ProjectInfoDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const initial = calendar.projectStart ?? '';
  const [date, setDate] = useState(initial);
  const [error, setError] = useState('');

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  const valid = !date || isDate(date);
  const current = useMemo(() => previewProjectStart(tasks, links, calendar, calendar.projectStart), [tasks, links, calendar]);
  const preview = useMemo(
    () => (valid ? previewProjectStart(tasks, links, calendar, date || undefined) : undefined),
    [tasks, links, calendar, date, valid],
  );
  const changed = date !== initial;
  const shown = changed && preview && !preview.error ? preview : current;
  const workdays = [1, 2, 3, 4, 5, 6, 0].filter(d => calendar.weekdays.includes(d)).map(d => WEEKDAY_SHORT[d]);

  function apply() {
    if (!valid) {
      setError('Data de início inválida.');
      return;
    }
    const message = onApply(date || undefined);
    if (message) setError(message);
    else onClose();
  }

  const row = 'grid grid-cols-[9rem_minmax(0,1fr)] items-baseline gap-3 py-2';
  return (
    <dialog
      ref={ref}
      aria-labelledby="project-info-title"
      onCancel={e => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto max-h-[92vh] w-[min(95vw,52rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 shadow-xl backdrop:bg-slate-900/55"
    >
      <div className="flex max-h-[92vh] flex-col">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0">
            <p className="eyebrow">Projeto</p>
            <h3 id="project-info-title" className="mt-1 text-base font-bold text-slate-900">
              Informações do projeto
            </h3>
            <p className="mt-0.5 text-xs leading-5 text-slate-500">
              {canEdit
                ? 'Como em Projeto › Informações sobre o projeto, do MS Project: a data de início vale para o cronograma inteiro.'
                : 'Só consulta: libere a edição do cronograma para mudar a data de início.'}
            </p>
          </div>
          <button type="button" className="button-ghost shrink-0 px-2" onClick={onClose} aria-label="Fechar sem aplicar">
            <X size={16} aria-hidden />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 gap-6 overflow-auto px-5 py-4 md:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="min-w-0 divide-y divide-slate-100 text-sm">
            <div className={row}>
              <label htmlFor="project-start" className="font-semibold text-slate-700">
                Data de início
              </label>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    id="project-start"
                    type="date"
                    className="field w-44"
                    disabled={!canEdit}
                    value={date}
                    onChange={e => {
                      setDate(e.target.value);
                      setError('');
                    }}
                  />
                  {canEdit && date && (
                    <button
                      type="button"
                      className="button-ghost px-2 py-1 text-xs"
                      onClick={() => {
                        setDate('');
                        setError('');
                      }}
                    >
                      Limpar
                    </button>
                  )}
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  {date && isDate(date)
                    ? `Agendar a partir da data de início: ${shortDay(date)}.`
                    : 'Sem data: cada tarefa sem predecessora fica no início que tem hoje.'}
                </p>
              </div>
            </div>
            <div className={row}>
              <span className="font-semibold text-slate-700">Data de término</span>
              <span className="text-slate-800">
                {shown.finish ? shortDay(shown.finish) : '—'}
                <span className="ml-2 text-xs text-slate-500">calculada pelo cronograma</span>
              </span>
            </div>
            <div className={row}>
              <span className="font-semibold text-slate-700">Início do cronograma</span>
              <span className="text-slate-800">{shown.start ? shortDay(shown.start) : '—'}</span>
            </div>
            <div className={row}>
              <span className="font-semibold text-slate-700">Data atual</span>
              <span className="text-slate-800">{shortDay(today)}</span>
            </div>
            <div className={row}>
              <span className="font-semibold text-slate-700">Calendário</span>
              <span className="text-slate-800">
                {workdays.join(', ')} · {calendar.hoursPerDay.toLocaleString('pt-BR')} h por dia ·{' '}
                {plural(calendar.holidays.length, 'dia sem trabalho', 'dias sem trabalho')}
                <span className="block text-xs text-slate-500">Muda em “Calendário de trabalho”, no fim da página.</span>
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-5 text-slate-600">
            <p className="font-semibold text-slate-800">Como a data vale</p>
            <ol className="mt-2 list-decimal space-y-1.5 pl-4">
              <li>Toda tarefa sem predecessora que ainda não começou passa a começar na data de início.</li>
              <li>As predecessoras continuam mandando: se a rede exigir data posterior, ela prevalece.</li>
              <li>
                “Não iniciar antes de” e “Não terminar antes de” depois da data seguram a tarefa; antes dela, a tarefa vai para a data de
                início.
              </li>
              <li>
                Data real, “Deve iniciar em”, “Deve terminar em”, “Não iniciar depois de” e “Não terminar depois de” não mudam, mesmo antes
                da data.
              </li>
              <li>Limpar a data não volta nada para trás: cada tarefa solta fica onde está e passa a valer o início dela.</li>
            </ol>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 px-5 py-3">
          {error ? (
            <p role="alert" className="mr-auto text-xs font-semibold text-danger">
              {error}
            </p>
          ) : preview?.error ? (
            <p role="alert" className="mr-auto text-xs font-semibold text-danger">
              {preview.error}
            </p>
          ) : (
            canEdit &&
            changed &&
            preview && (
              <p className="mr-auto text-xs text-slate-500">
                Ao aplicar,{' '}
                {preview.moved ? `${plural(preview.moved, 'tarefa muda', 'tarefas mudam')} de data` : 'nenhuma tarefa muda de data'}
                {preview.finish && preview.finish !== current.finish ? ` e o término vai para ${shortDay(preview.finish)}` : ''}.
              </p>
            )
          )}
          {canEdit ? (
            <>
              <button type="button" className="button-ghost" onClick={onClose}>
                Cancelar
              </button>
              <button type="button" className="button" disabled={!changed || !valid || !!preview?.error} onClick={apply}>
                Aplicar
              </button>
            </>
          ) : (
            <button type="button" className="button-ghost" onClick={onClose}>
              Fechar
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
