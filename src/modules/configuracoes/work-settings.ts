'use client';
import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_SIENGE_ACCOUNT,
  isSiengeDailyMode,
  toSiengeAccount,
  type SiengeAccount,
  type SiengeDailyMode,
} from '@/domain/sienge-account';

export type WorkLocation = { place: string; latitude: number; longitude: number };
export type WorkSettings = {
  available: boolean;
  weekOneStart: string | null;
  place: string | null;
  latitude: number | null;
  longitude: number | null;
  /** Falso enquanto a migração 0029 não foi aplicada: o local não pode ser lido nem salvo. */
  locationAvailable: boolean;
  /** Código do empreendimento do Sienge ligado à obra (orçamento da visão Custos), ou nulo. */
  siengeBuildingId: number | null;
  /** Falso enquanto a migração 0057 não foi aplicada: a ligação não pode ser lida nem salva. */
  siengeAvailable: boolean;
  /** De qual Sienge é a obra (05/12/2026): o da ATR ou o da Dreamis (Tauá). O empreendimento é dessa conta. */
  siengeAccount: SiengeAccount;
  /** Falso enquanto a migração 0067 não foi aplicada: toda obra é da ATR e a Dreamis não pode ser escolhida. */
  siengeAccountAvailable: boolean;
  /** Como a mão de obra do Diário de Obra vai ao Sienge nesta obra (08/12/2026): 'type' (por empresa, tipo de
   * equipe), 'resource' (por função, insumo de mão de obra do orçamento) ou nulo = o padrão da conta. */
  siengeDailyMode: SiengeDailyMode | null;
  /** Falso enquanto a migração 0070 não foi aplicada: o modo é sempre o padrão da conta. */
  siengeDailyModeAvailable: boolean;
};
type State = { status: 'loading' } | { status: 'error' } | ({ status: 'ready' } & WorkSettings);

/** O local só existe com as três colunas preenchidas; qualquer uma vazia é "não informado". */
export function locationOf(settings: Pick<WorkSettings, 'place' | 'latitude' | 'longitude'>): WorkLocation | null {
  const { place, latitude, longitude } = settings;
  if (!place || latitude === null || longitude === null) return null;
  return { place, latitude, longitude };
}

/** Configurações da obra que vivem fora do snapshot (`/api/work-settings`): a semana 1, o local e o
 * empreendimento do Sienge (com a conta do Sienge a que ele pertence).
 * Enquanto carregam, ou se falharem, quem usa cai no comportamento automático — a planilha não
 * espera por elas. Cada `save*` manda só a sua chave; a rota preserva o resto. */
export function useWorkSettings(workId: string) {
  const [state, setState] = useState<State>({ status: 'loading' });
  useEffect(() => {
    let active = true;
    fetch(`/api/work-settings?workId=${encodeURIComponent(workId)}`, { cache: 'no-store' })
      .then(async res => {
        if (!res.ok) throw new Error();
        return res.json() as Promise<WorkSettings>;
      })
      .then(settings => {
        if (active) setState({ status: 'ready', ...settings });
      })
      .catch(() => {
        if (active) setState({ status: 'error' });
      });
    return () => {
      active = false;
    };
  }, [workId]);
  const save = useCallback(
    async (patch: {
      weekOneStart?: string | null;
      location?: WorkLocation | null;
      siengeBuildingId?: number | null;
      siengeAccount?: SiengeAccount;
      siengeDailyMode?: SiengeDailyMode | null;
    }) => {
      const res = await fetch('/api/work-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workId, ...patch }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? 'Não foi possível salvar.');
      setState({ status: 'ready', ...(body as WorkSettings) });
    },
    [workId],
  );
  const saveWeekOne = useCallback((weekOneStart: string | null) => save({ weekOneStart }), [save]);
  const saveLocation = useCallback((location: WorkLocation | null) => save({ location }), [save]);
  /** Liga a obra ao empreendimento `siengeBuildingId` da conta `siengeAccount`; nulo desfaz a ligação (e a obra
   * volta para a ATR). A conta só vai junto com um empreendimento: trocar de conta é escolher um da conta nova. */
  const saveSiengeBuilding = useCallback(
    (siengeBuildingId: number | null, siengeAccount: SiengeAccount = DEFAULT_SIENGE_ACCOUNT) =>
      save(siengeBuildingId === null ? { siengeBuildingId } : { siengeBuildingId, siengeAccount }),
    [save],
  );
  /** Escolhe como a mão de obra do diário vai ao Sienge nesta obra; nulo volta ao padrão da conta. */
  const saveSiengeDailyMode = useCallback((siengeDailyMode: SiengeDailyMode | null) => save({ siengeDailyMode }), [save]);
  const ready = state.status === 'ready';
  return {
    state,
    weekOneStart: ready ? state.weekOneStart : null,
    location: ready ? locationOf(state) : null,
    locationAvailable: ready && state.locationAvailable,
    siengeBuildingId: ready ? (state.siengeBuildingId ?? null) : null,
    siengeAvailable: ready && !!state.siengeAvailable,
    siengeAccount: ready ? toSiengeAccount(state.siengeAccount) : DEFAULT_SIENGE_ACCOUNT,
    siengeAccountAvailable: ready && !!state.siengeAccountAvailable,
    siengeDailyMode: ready && isSiengeDailyMode(state.siengeDailyMode) ? state.siengeDailyMode : null,
    siengeDailyModeAvailable: ready && !!state.siengeDailyModeAvailable,
    saveWeekOne,
    saveLocation,
    saveSiengeBuilding,
    saveSiengeDailyMode,
  };
}
