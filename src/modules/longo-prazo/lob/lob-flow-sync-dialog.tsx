'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import type { LobData, LocalDate, ServiceFlow } from '@/domain/lob';
import { flowChangedSince, flowLaunches, flowSyncLines, planFlowSync, type FlowSyncPlan } from '@/domain/lob-flow-sync';
import { formatTimestamp } from '@/shared/format';
import { fetchFlows } from './lob-api';

/* Atualizar a Linha de Balanço pelo fluxo (03/12/2026, pedido do usuário: "ao mudar o fluxo, quero que o sistema
 * automaticamente pergunte se pode atualizar na linha de balanço"). Ao abrir a Linha de Balanço, cada fluxo
 * lançado na obra que mudou depois do lançamento (ou da última atualização) vira uma pergunta, com o que muda
 * em cada bloco pela mesma conta do servidor (`planFlowSync`). "Agora não" guarda, neste navegador, a revisão
 * dispensada: a pergunta volta quando o fluxo mudar de novo. `?atualizar=<fluxo>` (o atalho do editor do fluxo)
 * pergunta mesmo depois de dispensada. */

const dismissKey = (workId: string, flowId: string) => `obra360:lob-fluxo-dispensado:${workId}:${flowId}`;
function readDismissed(workId: string, flowId: string): number {
  try {
    return Number(window.localStorage.getItem(dismissKey(workId, flowId))) || 0;
  } catch {
    return 0;
  }
}

export interface FlowSyncPrompt {
  flow: ServiceFlow;
}

/** A pergunta da vez (um fluxo por vez) e como dispensá-la. `onNotice` recebe os avisos do atalho
 * `?atualizar=` que não viram pergunta (fluxo não lançado aqui, ou a obra já igual ao fluxo). */
export function useFlowSyncPrompt({
  workId,
  data,
  today,
  enabled,
  forcedFlowId,
  onNotice,
}: {
  workId: string;
  data: LobData | undefined;
  today: LocalDate;
  enabled: boolean;
  forcedFlowId?: string;
  onNotice: (text: string) => void;
}) {
  const [flows, setFlows] = useState<ServiceFlow[]>();
  const [forced, setForced] = useState(forcedFlowId);
  // Revisões dispensadas nesta visita (o localStorage guarda as de antes).
  const [dismissed, setDismissed] = useState<Record<string, number>>({});
  const noticeRef = useRef(onNotice);
  useEffect(() => {
    noticeRef.current = onNotice;
  });
  const hasFlowLaunches = !!data?.launches.some(l => l.flowId);

  useEffect(() => {
    if (!enabled || !hasFlowLaunches) return;
    let alive = true;
    fetchFlows()
      .then(response => {
        if (!alive) return;
        // As dispensas de antes (deste navegador) chegam junto com a lista: a pergunta já dispensada não pisca.
        const stored = Object.fromEntries(response.flows.map(f => [f.id, readDismissed(workId, f.id)]));
        setDismissed(current => ({ ...stored, ...current }));
        setFlows(response.flows);
      })
      .catch(() => {
        // Sem a lista de fluxos não há o que perguntar; a tela segue normal.
      });
    return () => {
      alive = false;
    };
  }, [enabled, hasFlowLaunches, workId]);

  // O atalho do editor para um fluxo que não está lançado aqui, ou sem nada a mudar: avisa uma vez e sai.
  useEffect(() => {
    if (!forced || !flows || !data) return;
    const flow = flows.find(f => f.id === forced);
    let text = '';
    if (!flow) text = 'O fluxo não foi encontrado. Ele pode ter sido excluído.';
    else if (!flowLaunches(data.launches, flow.id).length) text = `O fluxo ${flow.name} não foi lançado nesta obra.`;
    else {
      const plan = safePlan(workId, flow, data, today, false);
      if (plan && plan.empty && !plan.report.dropped.some(d => d.removable))
        text = `A Linha de Balanço já está igual ao fluxo ${flow.name}.`;
    }
    if (!text) return;
    noticeRef.current(text);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- o aviso é dado uma vez e o atalho deixa de valer
    setForced(undefined);
  }, [forced, flows, data, workId, today]);

  const prompt = useMemo(
    () => (enabled && flows && data ? pickPrompt(flows, data, forced, dismissed, workId, today) : undefined),
    [enabled, flows, data, forced, dismissed, workId, today],
  );

  const dismiss = (flow: ServiceFlow) => {
    try {
      window.localStorage.setItem(dismissKey(workId, flow.id), String(flow.revision));
    } catch {
      // Navegador sem armazenamento: a dispensa vale só nesta visita.
    }
    setDismissed(current => ({ ...current, [flow.id]: flow.revision }));
    setForced(undefined);
  };
  /** Depois de atualizar: o atalho deixa de valer (a obra recarregada já não pede nada desse fluxo). */
  const done = () => setForced(undefined);
  return { prompt, dismiss, done };
}

/** O primeiro fluxo (o do atalho antes) lançado na obra, mudado depois e não dispensado, com algo a mudar. */
function pickPrompt(
  flows: ServiceFlow[],
  data: LobData,
  forced: string | undefined,
  dismissed: Record<string, number>,
  workId: string,
  today: LocalDate,
): FlowSyncPrompt | undefined {
  const ordered = forced ? [...flows].sort((a, b) => Number(b.id === forced) - Number(a.id === forced)) : flows;
  return ordered
    .filter(flow => flowLaunches(data.launches, flow.id).length > 0)
    .filter(flow => flow.id === forced || (flowChangedSince(flow, data.launches) && (dismissed[flow.id] ?? 0) < flow.revision))
    .map(flow => ({ flow, plan: safePlan(workId, flow, data, today, false) }))
    .filter(({ plan }) => plan && (!plan.empty || plan.report.dropped.some(d => d.removable)))
    .map(({ flow }) => ({ flow }))[0];
}

let previewSeq = 0;
function safePlan(workId: string, flow: ServiceFlow, data: LobData, today: LocalDate, removeDropped: boolean): FlowSyncPlan | undefined {
  try {
    return planFlowSync({
      workId,
      flow,
      data,
      today,
      now: new Date().toISOString(),
      newId: () => `previa-${++previewSeq}`,
      removeDropped,
    });
  } catch {
    // Fluxo que não pode mais ser lançado (por exemplo, com ciclo): não há o que perguntar.
    return undefined;
  }
}

export function FlowSyncDialog({
  workId,
  flow,
  data,
  today,
  onConfirm,
  onLater,
}: {
  workId: string;
  flow: ServiceFlow;
  data: LobData;
  today: LocalDate;
  onConfirm: (removeDropped: boolean, lines: string[]) => Promise<void>;
  onLater: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [removeDropped, setRemoveDropped] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  const plan = useMemo(() => safePlan(workId, flow, data, today, removeDropped), [workId, flow, data, today, removeDropped]);
  const lines = plan ? flowSyncLines(plan.report) : [];
  const dropped = plan?.report.dropped ?? [];
  const removable = dropped.reduce((sum, d) => sum + d.removable, 0);
  const launches = flowLaunches(data.launches, flow.id).length;
  const nothing = !plan || plan.empty;

  async function confirm() {
    setSaving(true);
    setError('');
    try {
      await onConfirm(removeDropped, lines);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível atualizar. Tente novamente.');
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby="lob-flow-sync-title"
      onCancel={e => {
        e.preventDefault();
        if (!saving) onLater();
      }}
      className="m-auto w-[min(95vw,40rem)] rounded-2xl border border-slate-200 bg-white p-0 shadow-xl backdrop:bg-slate-900/55"
    >
      <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
        <div className="min-w-0">
          <p className="eyebrow">Linha de Balanço</p>
          <h3 id="lob-flow-sync-title" className="mt-1 text-base font-bold text-slate-900">
            O fluxo {flow.name} mudou. Atualizar a Linha de Balanço?
          </h3>
          <p className="mt-0.5 text-xs leading-5 text-slate-500">
            Alterado em {formatTimestamp(flow.updatedAt)}, depois de lançado nesta obra
            {launches > 1 ? ` (${launches} lançamentos)` : ''}. Nada muda sem a sua confirmação.
          </p>
        </div>
        <button type="button" className="button-ghost shrink-0 px-2" onClick={onLater} disabled={saving} aria-label="Fechar sem atualizar">
          <X size={16} aria-hidden />
        </button>
      </div>

      <div className="max-h-[60vh] space-y-3 overflow-y-auto px-5 py-4 text-sm text-slate-700">
        {lines.length > 0 ? (
          <>
            <p className="font-semibold text-slate-900">O que muda na obra:</p>
            <ul className="list-disc space-y-1 pl-5">
              {lines.map(line => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </>
        ) : (
          <p>Nenhum bloco muda com o que o fluxo tem hoje.</p>
        )}
        {dropped.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5">
            <p className="font-semibold text-amber-900">Saíram do fluxo, mas continuam na obra:</p>
            <ul className="mt-1 list-disc pl-5 text-amber-900">
              {dropped.map(d => (
                <li key={d.name}>
                  {d.name}: {d.blocks} {d.blocks === 1 ? 'bloco' : 'blocos'}
                  {d.blocks > d.removable
                    ? ` (${d.blocks - d.removable} iniciado${d.blocks - d.removable === 1 ? '' : 's'} ou medido${d.blocks - d.removable === 1 ? '' : 's'})`
                    : ''}
                </li>
              ))}
            </ul>
            {removable > 0 && (
              <label className="mt-2 flex items-start gap-2 text-amber-900">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={removeDropped}
                  disabled={saving}
                  onChange={e => setRemoveDropped(e.target.checked)}
                />
                <span>
                  Excluir {removable === 1 ? 'o bloco não iniciado' : `os ${removable} blocos não iniciados`} desses serviços. Bloco
                  iniciado ou medido nunca é excluído.
                </span>
              </label>
            )}
          </div>
        )}
        <p className="text-xs leading-5 text-slate-500">
          Só vai para a obra o que mudou no fluxo (durações, predecessoras, esperas e tipos de ligação); o que foi ajustado à mão na Linha
          de Balanço fica. Blocos já iniciados não mudam de duração. As sucessoras andam para frente quando preciso; duração menor abre
          folga, que o botão “Remover folgas” fecha. Antes de gravar, o sistema guarda a linha de base automática “Antes de atualizar pelo
          fluxo”.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 px-5 py-3">
        {error && (
          <p role="alert" className="mr-auto text-xs font-semibold text-danger">
            {error}
          </p>
        )}
        <button type="button" className="button-ghost" onClick={onLater} disabled={saving}>
          Agora não
        </button>
        <button type="button" className="button" onClick={() => void confirm()} disabled={saving || nothing}>
          <RefreshCw size={15} aria-hidden />
          {saving ? 'Atualizando…' : 'Atualizar a Linha de Balanço'}
        </button>
      </div>
    </dialog>
  );
}
