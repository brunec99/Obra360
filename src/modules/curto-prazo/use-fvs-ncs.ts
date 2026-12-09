'use client';
import { useCallback, useEffect, useState } from 'react';
import type { FvsNcsResponse } from '@/domain/fvs-ncs';

/** As NCs da FVS da obra para o painel "NCs da FVS" e para a marca da linha ligada (09/12/2026), lidas de
 * `GET /api/curto-prazo/ncs`. A leitura só acontece com `enabled` (painel aberto ou alguma linha da obra ligada a
 * uma NC): fechado e sem linha ligada, a planilha não chama a FVS. `reload` relê ignorando o cache do servidor. A
 * resposta `available: false` (chave ausente, obra sem correspondente, FVS fora) chega em `response` com o motivo;
 * `error` é só falha de comunicação com o próprio servidor. */
export interface FvsNcsState {
  response?: FvsNcsResponse;
  loading: boolean;
  error: string;
  reload: () => void;
}

export function useFvsNcs(workId: string, enabled: boolean): FvsNcsState {
  const [state, setState] = useState<{ workId: string; response?: FvsNcsResponse; error: string }>({ workId, error: '' });
  const [request, setRequest] = useState<{ n: number; fresh: boolean }>({ n: 0, fresh: false });
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!workId || !enabled) return;
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    const query = `workId=${encodeURIComponent(workId)}${request.fresh ? '&fresh=1' : ''}`;
    fetch(`/api/curto-prazo/ncs?${query}`, { cache: 'no-store' })
      .then(async res => {
        const body = (await res.json().catch(() => ({}))) as FvsNcsResponse & { error?: string };
        if (!active) return;
        if (!res.ok) setState({ workId, error: body.error || 'Não foi possível ler as NCs da FVS.' });
        else setState({ workId, response: body, error: '' });
      })
      .catch(() => {
        if (active) setState({ workId, error: 'Falha na comunicação com o servidor.' });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [workId, enabled, request]);
  const reload = useCallback(() => setRequest(current => ({ n: current.n + 1, fresh: true })), []);
  const current: { response?: FvsNcsResponse; error: string } = state.workId === workId ? state : { error: '' };
  return { response: current.response, error: current.error, loading, reload };
}
