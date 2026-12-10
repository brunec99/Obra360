'use client';
import { useCallback, useEffect, useState } from 'react';
import type { WorkContractorCommand, WorkContractorsResponse } from '@/domain/hub-contractors';

/** Leitura e gravação das ligações empresa da obra × empreiteiro do portal do Hub (10/12/2026, etapa 2), pela rota
 * `/api/work-contractors`. A leitura do portal fica no servidor (chave da FVS, cache de 10 minutos) e só começa
 * quando o trecho observado aparece na tela (`observe`), para não atrasar a abertura das Configurações; `reread`
 * pede `fresh=1`. Cada comando devolve a situação já atualizada, que substitui a da tela. */
export type WorkContractorsState =
  { status: 'idle' } | { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: WorkContractorsResponse };

const FAILURE = 'Falha na comunicação com o servidor.';

async function readBody(res: Response): Promise<WorkContractorsResponse> {
  const body = (await res.json().catch(() => ({}))) as WorkContractorsResponse & { error?: string };
  if (!res.ok) throw new Error(typeof body.error === 'string' && body.error ? body.error : FAILURE);
  return body;
}
const messageOf = (cause: unknown) => (cause instanceof Error && cause.message ? cause.message : FAILURE);
const readContractors = (workId: string, fresh: boolean) =>
  fetch(`/api/work-contractors?workId=${encodeURIComponent(workId)}${fresh ? '&fresh=1' : ''}`, { cache: 'no-store' }).then(readBody);

export interface WorkContractors {
  /** Ref do trecho que dispara a leitura ao aparecer na tela. */
  observe: (node: Element | null) => void;
  state: WorkContractorsState;
  /** "Reler": consulta o portal de novo, sem o cache do servidor. Falha com a lista já na tela: mantém a lista e lança. */
  reread: () => Promise<void>;
  rereading: boolean;
  /** Envia o comando; lança `Error` com a mensagem do servidor quando ele recusa. */
  send: (command: WorkContractorCommand) => Promise<WorkContractorsResponse>;
}

export function useWorkContractors(workId: string): WorkContractors {
  const [node, setNode] = useState<Element | null>(null);
  const [visible, setVisible] = useState(false);
  const [result, setResult] = useState<{ workId: string; state: WorkContractorsState }>();
  const [rereading, setRereading] = useState(false);

  useEffect(() => {
    if (visible || !node) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [node, visible]);

  useEffect(() => {
    if (!visible || !workId) return;
    let active = true;
    readContractors(workId, false)
      .then(data => {
        if (active) setResult({ workId, state: { status: 'ready', data } });
      })
      .catch(cause => {
        if (active) setResult({ workId, state: { status: 'error', message: messageOf(cause) } });
      });
    return () => {
      active = false;
    };
  }, [visible, workId]);

  const reread = useCallback(async () => {
    setRereading(true);
    try {
      const data = await readContractors(workId, true);
      setResult({ workId, state: { status: 'ready', data } });
    } catch (cause) {
      const message = messageOf(cause);
      setResult(prev =>
        prev?.workId === workId && prev.state.status === 'ready' ? prev : { workId, state: { status: 'error', message } },
      );
      throw new Error(message);
    } finally {
      setRereading(false);
    }
  }, [workId]);

  const send = useCallback(
    async (command: WorkContractorCommand) => {
      let data: WorkContractorsResponse;
      try {
        const res = await fetch('/api/work-contractors', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(command),
        });
        data = await readBody(res);
      } catch (cause) {
        throw new Error(messageOf(cause));
      }
      setResult({ workId, state: { status: 'ready', data } });
      return data;
    },
    [workId],
  );

  const state: WorkContractorsState =
    result && result.workId === workId ? result.state : visible ? { status: 'loading' } : { status: 'idle' };
  return { observe: setNode, state, reread, rereading, send };
}
