'use client';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { LocalDate } from '@/domain/long-term-plan';
import {
  CONTRACT_STEP_LABELS,
  CONTRACT_STEPS,
  INTERNAL_STEP_LABELS,
  isContractStep,
  RESPONSIBLE_OPTIONS,
  STEP_RESPONSIBLE,
  SUPPLY_LIMITS,
  type ContractStep,
  type SupplyRow,
} from '@/domain/supply';
import { useToast } from '@/modules/layout/toast';
import { Callout } from '@/modules/planejamento/ui';
import { errorText, fetchSupplyHistory, saveSupplyContract, type SupplyHistoryEvent } from '@/modules/suprimentos/api';
import { formatDate, formatTimestamp } from '@/shared/format';
import { KindTag, SituationChip, WorkChip } from './supply-parts';
import { blocksText, contractHistory, daysText } from './supply-view';

/** Janela da contratação (Tela 1 do modelo, regra 11): o que a conta diz (necessidade em obra, de onde vem, a
 * antecedência e a fonte, "cotar junto", as cinco etapas e o fornecedor com as datas-limite e o responsável sugerido
 * pela planilha) e o que se registra: etapa atual, responsável, próxima ação e até quando. Ao trocar a etapa com o
 * responsável vazio, ele vem preenchido pela planilha ("Pela planilha: …"). Salvar grava pela rota da contratação e
 * quem abriu relê a aba; erro da API aparece aqui mesmo. Sem `canEdit`, tudo fica só para leitura.
 *
 * Embaixo, o histórico desta contratação: o da obra (`/api/suprimentos/historico?workId=`) recortado aos eventos que
 * falam deste insumo e desta frente (`contractHistory`); sem nenhum, não aparece. `<dialog>` nativo, como os do
 * Quadro de Restrições: foco preso, Esc fecha (menos no meio de uma gravação). */

type History = { status: 'loading' } | { status: 'error' } | { status: 'ready'; events: SupplyHistoryEvent[] };

interface Draft {
  step: ContractStep;
  responsible: string;
  nextAction: string;
  nextActionOn: string;
}
const draftOf = (row: SupplyRow): Draft => ({
  step: row.contract?.step ?? row.step,
  responsible: row.contract?.responsible ?? '',
  nextAction: row.contract?.nextAction ?? '',
  nextActionOn: row.contract?.nextActionOn ?? '',
});
const sameDraft = (a: Draft, b: Draft) =>
  a.step === b.step &&
  a.responsible.trim() === b.responsible.trim() &&
  a.nextAction.trim() === b.nextAction.trim() &&
  a.nextActionOn === b.nextActionOn;

const LABEL = 'grid gap-1 text-xs font-semibold text-slate-600';
const TH = 'px-2 pb-1.5 text-left text-[11px] font-bold text-slate-500';

export function ContractDialog({
  row,
  color,
  today,
  canEdit,
  people,
  onClose,
  onSaved,
}: {
  row: SupplyRow;
  color: string;
  today: LocalDate;
  canEdit: boolean;
  /** id → nome de quem gravou. */
  people: Readonly<Record<string, string>>;
  onClose: () => void;
  /** Chamado depois de gravar: quem abriu relê a aba. */
  onSaved: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const listId = useId();
  const { toast } = useToast();
  const [initial] = useState(() => draftOf(row));
  const [draft, setDraft] = useState<Draft>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [history, setHistory] = useState<History>({ status: 'loading' });

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  useEffect(() => {
    let active = true;
    fetchSupplyHistory(row.workId, 200)
      .then(response => active && setHistory({ status: 'ready', events: contractHistory(response.events ?? [], row) }))
      .catch(() => active && setHistory({ status: 'error' }));
    return () => {
      active = false;
    };
    // A contratação aberta não muda enquanto a janela existe (quem abre monta, quem fecha desmonta).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row.key]);

  const patch = (next: Partial<Draft>) => {
    setDraft(current => ({ ...current, ...next }));
    setError('');
  };
  const changeStep = (value: string) => {
    if (!isContractStep(value)) return;
    setDraft(current => ({
      ...current,
      step: value,
      responsible: current.responsible.trim() ? current.responsible : STEP_RESPONSIBLE[value],
    }));
    setError('');
  };

  const changed = !sameDraft(draft, initial);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !canEdit || !changed) return;
    setBusy(true);
    setError('');
    try {
      await saveSupplyContract({
        workId: row.workId,
        itemId: row.itemId,
        front: row.front,
        step: draft.step,
        responsible: draft.responsible.trim(),
        nextAction: draft.nextAction.trim(),
        nextActionOn: draft.nextActionOn || null,
      });
      toast({ title: 'Contratação salva.', description: `${row.itemName} · ${row.workName}`, tone: 'success' });
      onSaved();
      onClose();
    } catch (cause) {
      setError(errorText(cause, 'Não foi possível salvar a contratação.'));
    } finally {
      setBusy(false);
    }
  };

  const suggested = STEP_RESPONSIBLE[draft.step];
  const current = row.step;
  const updatedBy = row.contract ? people[row.contract.updatedBy] : undefined;

  return (
    <dialog
      ref={dialog}
      data-tour="suprimentos-contratacao"
      aria-labelledby={titleId}
      onCancel={event => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClose={event => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="custom-scrollbar m-auto max-h-[92dvh] w-[min(40rem,94vw)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-900/55"
    >
      <div className="grid gap-2 border-b border-slate-100 px-5 pb-3 pt-4">
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="flex flex-wrap items-center gap-2 text-lg font-bold leading-snug">
            <WorkChip code={row.workCode} name={row.workName} color={color} />
            <span>
              {row.itemName}
              {row.front ? ` · ${row.front}` : ''}
            </span>
          </h2>
          <button type="button" className="button-ghost shrink-0 px-2.5 py-1 text-xs" onClick={onClose} disabled={busy}>
            Fechar
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-slate-700">
          <SituationChip situation={row.situation} />
          {row.start ? (
            <span>
              Começar até <b className="tabular-nums">{formatDate(row.start)}</b>
              {row.daysToStart !== undefined && ` (${daysText(row.daysToStart)})`}
            </span>
          ) : (
            <span>Sem data</span>
          )}
          <KindTag kind={row.kind} />
          <span className="text-slate-500">{row.workName}</span>
        </div>
      </div>

      <div className="grid gap-4 px-5 pb-5 pt-3 text-[13px]">
        <dl className="grid gap-x-3 gap-y-2 sm:grid-cols-[10rem_minmax(0,1fr)]">
          <Item label="Necessidade em obra">
            {row.need ? (
              <>
                <b className="tabular-nums">{formatDate(row.need)}</b>
                {row.end && <span className="text-slate-600"> · consumo até {formatDate(row.end)}</span>}
              </>
            ) : (
              <span className="text-amber-900">Sem data: a atividade que leva o insumo falta na Linha de Balanço de {row.workName}.</span>
            )}
          </Item>
          {row.activities.length > 0 && (
            <Item label="Vem de">
              <ul className="grid gap-1">
                {row.activities.map(activity => (
                  <li key={activity.activityId}>
                    {activity.activityName} →{' '}
                    {activity.services.map((service, index) => (
                      <span key={service.serviceId}>
                        {index > 0 && ', '}“{service.name}” <span className="text-slate-500">({blocksText(service.blocks)})</span>
                      </span>
                    ))}
                  </li>
                ))}
              </ul>
            </Item>
          )}
          {row.missingActivities.length > 0 && (
            <Item label="Falta na Linha de Balanço">
              {row.missingActivities.map(a => a.activityName).join(', ')}
              <span className="block text-xs text-slate-500">
                {row.hasDate
                  ? 'Esta atividade não entra na data até aparecer na Linha de Balanço.'
                  : 'Por isso a contratação está sem data.'}
              </span>
            </Item>
          )}
          {row.leadDays !== undefined && (
            <Item label="Antecedência">
              <b>{row.leadDays} dias úteis</b> = {row.internalDays ?? 0} do fluxo interno + {row.supplierDays ?? 0} do fornecedor
              {row.supplierConfirmed === false && <span className="text-slate-600"> (prazo do fornecedor a confirmar)</span>}
              {(row.source || row.leadFromWork) && (
                <span className="block text-xs text-slate-500">
                  {row.leadFromWork && <b className="font-semibold text-slate-700">Lead time próprio da obra. </b>}
                  {row.source}
                </span>
              )}
            </Item>
          )}
          {row.together.length > 0 && (
            <Item label="Cotar junto">
              <ul className="grid gap-1">
                {row.together.map(other => (
                  <li key={`${other.workId}|${other.front}`}>
                    {other.workName}
                    {other.front ? ` (${other.front})` : ''}, começar até <span className="tabular-nums">{formatDate(other.start)}</span>
                  </li>
                ))}
              </ul>
            </Item>
          )}
          {row.contract && (
            <Item label="Registrado">
              {updatedBy ? `${updatedBy}, ` : ''}
              {formatTimestamp(row.contract.updatedAt)}
            </Item>
          )}
        </dl>

        {row.milestones && row.milestones.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] border-collapse text-[12.5px] tabular-nums">
              <caption className="sr-only">Etapas da contratação, com as datas-limite e o responsável sugerido</caption>
              <thead>
                <tr className="border-b border-slate-300">
                  <th scope="col" className={TH}>
                    Etapa
                  </th>
                  <th scope="col" className={TH}>
                    De
                  </th>
                  <th scope="col" className={TH}>
                    Até
                  </th>
                  <th scope="col" className={TH}>
                    Responsável sugerido
                  </th>
                </tr>
              </thead>
              <tbody>
                {row.milestones.map(m => (
                  <StepRow
                    key={m.step}
                    on={current === m.step}
                    label={INTERNAL_STEP_LABELS[m.step]}
                    from={m.from}
                    to={m.to}
                    note={`${STEP_RESPONSIBLE[m.step]} · ${m.days} d.u.`}
                  />
                ))}
                {row.signature && row.need && (
                  <StepRow
                    on={current === 'contratada'}
                    label="Fornecedor"
                    from={row.signature}
                    to={row.need}
                    note={`${STEP_RESPONSIBLE.contratada} · ${row.supplierDays ?? 0} d.u.${row.supplierConfirmed === false ? ' · a confirmar' : ''}`}
                  />
                )}
              </tbody>
            </table>
          </div>
        )}

        <form onSubmit={submit} noValidate className="grid gap-3">
          <fieldset disabled={!canEdit || busy} className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
            <legend className="sr-only">Registro da contratação</legend>
            <label className={LABEL}>
              Etapa atual
              <select className="field" value={draft.step} onChange={event => changeStep(event.target.value)}>
                {CONTRACT_STEPS.map(step => (
                  <option key={step} value={step}>
                    {CONTRACT_STEP_LABELS[step]}
                  </option>
                ))}
              </select>
            </label>
            <label className={LABEL}>
              Responsável
              <input
                className="field"
                list={listId}
                value={draft.responsible}
                maxLength={SUPPLY_LIMITS.responsible}
                placeholder="Escolha ou escreva"
                onChange={event => patch({ responsible: event.target.value })}
              />
              <datalist id={listId}>
                {RESPONSIBLE_OPTIONS.map(option => (
                  <option key={option} value={option} />
                ))}
              </datalist>
              {suggested && <span className="text-[11.5px] font-normal text-slate-500">Pela planilha: {suggested}</span>}
            </label>
            <label className={`${LABEL} sm:col-span-2`}>
              Próxima ação
              <input
                className="field"
                value={draft.nextAction}
                maxLength={SUPPLY_LIMITS.nextAction}
                placeholder="Ex.: mandar a EAP para Custos"
                onChange={event => patch({ nextAction: event.target.value })}
              />
            </label>
            <label className={LABEL}>
              Até
              <input
                type="date"
                className="field"
                value={draft.nextActionOn}
                onChange={event => patch({ nextActionOn: event.target.value })}
              />
              {draft.nextActionOn && draft.nextActionOn < today && (
                <span className="text-[11.5px] font-semibold text-rose-800">Essa data já passou.</span>
              )}
            </label>
          </fieldset>
          {!canEdit && <p className="text-xs text-slate-500">Só leitura: você vê a contratação, mas não pode alterar o registro.</p>}
          {error && (
            <Callout tone="danger" role="alert">
              {error}
            </Callout>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="button-ghost" onClick={onClose} disabled={busy}>
              Fechar
            </button>
            {canEdit && (
              <button type="submit" className="button" disabled={busy || !changed}>
                {busy ? 'Salvando…' : 'Salvar'}
              </button>
            )}
          </div>
        </form>

        {history.status === 'error' && <p className="text-xs text-slate-500">Não foi possível ler o histórico agora.</p>}
        {history.status === 'ready' && history.events.length > 0 && (
          <section aria-labelledby={`${titleId}-historico`} className="border-t border-slate-100 pt-3">
            <h3 id={`${titleId}-historico`} className="text-[13px] font-semibold text-slate-900">
              Histórico
            </h3>
            <ul className="mt-2 grid gap-1.5 text-xs text-slate-600">
              {history.events.map(event => (
                <li key={event.id}>
                  <span className="tabular-nums text-slate-500">{formatTimestamp(event.at)}</span>
                  {event.authorName && <span className="font-semibold text-slate-700"> · {event.authorName}</span>}
                  {event.summary && <span> · {event.summary}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </dialog>
  );
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-[12.5px] font-semibold text-slate-500">{label}</dt>
      <dd className="m-0 min-w-0">{children}</dd>
    </>
  );
}

function StepRow({ on, label, from, to, note }: { on: boolean; label: string; from: LocalDate; to: LocalDate; note: string }) {
  return (
    <tr
      aria-current={on ? 'step' : undefined}
      className={`border-b border-slate-100 ${on ? 'bg-primary-soft font-semibold text-primary-ink' : ''}`}
    >
      <td className="px-2 py-1.5">
        {label}
        {on && <span className="sr-only"> (etapa atual)</span>}
      </td>
      <td className="whitespace-nowrap px-2 py-1.5">{formatDate(from)}</td>
      <td className="whitespace-nowrap px-2 py-1.5">{formatDate(to)}</td>
      <td className={`px-2 py-1.5 ${on ? '' : 'text-slate-500'}`}>{note}</td>
    </tr>
  );
}
