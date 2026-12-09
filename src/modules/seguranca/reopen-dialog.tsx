'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LoaderCircle, RotateCcw } from 'lucide-react';
import { SAFETY_LIMITS, type SafetyCommand, type SafetyItem } from '@/domain/safety';
import { Field } from '@/modules/planejamento/forms';
import { Callout } from '@/modules/planejamento/ui';
import { useToast } from '@/modules/layout/toast';
import { formatDate } from '@/shared/format';
import { isSafetyConflict } from './api';

const errorText = (cause: unknown, fallback: string) => (cause instanceof Error && cause.message ? cause.message : fallback);

/** Reabre um apontamento finalizado da aba 3.1 (pedido da Renata, SST, 09/12/2026): a justificativa é
 * obrigatória, fica gravada no apontamento e vai por e-mail aos TSTs da obra (o servidor envia depois de
 * gravar; quem reabriu não recebe). Reabrir apaga a data e o "como foi corrigido"; as fotos da correção ficam.
 * Num 409 (outra gravação chegou antes) avisa e fecha, para a lista recarregar. */
export function SafetyReopenDialog(props: { item: SafetyItem; execute: (c: SafetyCommand) => Promise<void>; onClose: () => void }) {
  const { item, execute, onClose } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const { toast } = useToast();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  const trimmed = reason.trim();
  const ready = trimmed.length > 0 && trimmed.length <= SAFETY_LIMITS.maxReopenReason && !busy && item.status === 'resolved';
  const close = () => {
    if (!busy) dialog.current?.close();
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError('');
    try {
      await execute({ type: 'reopen_item', itemId: item.id, reason: trimmed });
    } catch (cause) {
      setBusy(false);
      if (isSafetyConflict(cause)) {
        toast({ title: 'Não foi possível reabrir o apontamento.', description: errorText(cause, ''), tone: 'danger' });
        dialog.current?.close();
        return;
      }
      setError(errorText(cause, 'Não foi possível reabrir o apontamento.'));
      return;
    }
    setBusy(false);
    toast({ title: 'Apontamento reaberto.', description: 'Os TSTs da obra recebem a justificativa por e-mail.', tone: 'success' });
    dialog.current?.close();
  };

  return (
    <dialog
      ref={dialog}
      onCancel={event => {
        if (busy) event.preventDefault();
      }}
      onClose={event => {
        if (event.target === event.currentTarget) onClose();
      }}
      aria-labelledby="seguranca-reabrir-titulo"
      className="m-auto max-h-[92dvh] w-[min(36rem,94vw)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-0 shadow-xl custom-scrollbar backdrop:bg-slate-900/55"
    >
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="eyebrow">Segurança do trabalho{item.location ? ` · ${item.location}` : ''}</p>
            <h3 id="seguranca-reabrir-titulo" className="mt-1 text-base font-bold text-slate-900">
              Reabrir apontamento
            </h3>
          </div>
          <button type="button" className="button-ghost min-h-11" onClick={close} disabled={busy}>
            Fechar
          </button>
        </div>

        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
          <p className="text-sm leading-6 whitespace-pre-line text-slate-800">{item.description}</p>
          <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
            <div>
              <dt className="inline font-semibold">Apontado: </dt>
              <dd className="inline">{formatDate(item.observedOn)}</dd>
            </div>
            {item.correctedOn && (
              <div>
                <dt className="inline font-semibold">Finalizado: </dt>
                <dd className="inline">{formatDate(item.correctedOn)}</dd>
              </div>
            )}
            <div>
              <dt className="inline font-semibold">Risco: </dt>
              <dd className="inline">
                {item.consequence} · {item.probability}
              </dd>
            </div>
          </dl>
          {item.resolutionNote && (
            <p className="mt-2 text-xs leading-5 whitespace-pre-line text-slate-600">
              <span className="font-semibold">Como foi corrigido: </span>
              {item.resolutionNote}
            </p>
          )}
        </div>

        <form className="mt-5 space-y-4" onSubmit={submit} noValidate>
          <fieldset disabled={busy} className="space-y-4">
            <Field
              label="Justificativa da reabertura"
              hint={`Obrigatória, até ${SAFETY_LIMITS.maxReopenReason} caracteres. Vai por e-mail aos TSTs da obra.`}
            >
              <textarea
                className="field min-h-24"
                required
                autoFocus
                maxLength={SAFETY_LIMITS.maxReopenReason}
                value={reason}
                onChange={e => setReason(e.target.value)}
                placeholder="Ex.: guarda-corpo foi retirado de novo para a passagem do material da alvenaria."
              />
            </Field>
          </fieldset>
          <p className="text-xs leading-5 text-slate-500">
            O apontamento volta a ficar em aberto: a data de correção e o “como foi corrigido” são apagados; as fotos da correção continuam
            salvas.
          </p>

          {error && (
            <Callout tone="danger" role="alert">
              {error}
            </Callout>
          )}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-slate-100 pt-3">
            <button className="button min-h-11" type="submit" disabled={!ready}>
              {busy ? (
                <>
                  <LoaderCircle size={16} className="animate-spin" aria-hidden />
                  Reabrindo…
                </>
              ) : (
                <>
                  <RotateCcw size={16} aria-hidden />
                  {error ? 'Tentar de novo' : 'Reabrir apontamento'}
                </>
              )}
            </button>
            {!busy && !trimmed && (
              <span className="text-xs text-slate-500" role="status">
                Escreva a justificativa para reabrir.
              </span>
            )}
          </div>
        </form>
      </div>
    </dialog>
  );
}
