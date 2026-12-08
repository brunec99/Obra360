'use client';
import { useRef, useState } from 'react';
import { Link2 } from 'lucide-react';
import { usePlanning } from '@/modules/planejamento/planning-provider';
import { Callout } from '@/modules/planejamento/ui';
import { HelpNote } from '@/modules/layout/help-note';
import { useToast } from '@/modules/layout/toast';
import { suggestEnterprise, type SiengeEnterprise } from '@/domain/sienge-budget';
import {
  DEFAULT_SIENGE_ACCOUNT,
  SIENGE_ACCOUNT_LABEL,
  SIENGE_ACCOUNT_NAME,
  SIENGE_ACCOUNTS,
  SIENGE_DAILY_MODE,
  SIENGE_DAILY_MODE_LABEL,
  SIENGE_DAILY_MODES,
  isSiengeDailyMode,
  siengeCrewMode,
  type SiengeAccount,
  type SiengeDailyMode,
  toSiengeAccount,
} from '@/domain/sienge-account';
import { useWorkSettings } from './work-settings';

/** A lista de empreendimentos é sempre de uma conta do Sienge: o código 1 da Dreamis não é o 1 da ATR. */
type Listing =
  | { status: 'idle' }
  | { status: 'loading'; account: SiengeAccount }
  | { status: 'error'; account: SiengeAccount; message: string }
  | { status: 'ready'; account: SiengeAccount; enterprises: SiengeEnterprise[] };

/** " do Sienge da Dreamis" para as contas que não são a da ATR; vazio na ATR, para os textos de sempre. */
const accountPhrase = (account: SiengeAccount) =>
  account === DEFAULT_SIENGE_ACCOUNT ? '' : ` do Sienge da ${SIENGE_ACCOUNT_NAME[account]}`;
/** A rota dos empreendimentos; a da ATR segue sem parâmetro. */
const enterprisesUrl = (account: SiengeAccount) =>
  account === DEFAULT_SIENGE_ACCOUNT ? '/api/sienge/enterprises' : `/api/sienge/enterprises?account=${encodeURIComponent(account)}`;

/** Ligação da obra com o empreendimento do Sienge (23/11/2026): é dele que a visão Custos da Linha de
 * Balanço busca o orçamento ("Buscar do Sienge"). Todos veem a ligação; só o administrador escolhe ou
 * desfaz, porque ela decide o orçamento de qual empreendimento a obra enxerga.
 *
 * Conta do Sienge (05/12/2026): o administrador escolhe antes de qual Sienge é a obra (ATR ou Dreamis, onde
 * fica o Tauá), e a lista de empreendimentos vem dessa conta. A conta só é gravada junto com um empreendimento.
 *
 * Mão de obra do Diário de Obra (08/12/2026): com a obra ligada, o administrador escolhe como a mão de obra do diário
 * vai ao Sienge nesta obra: pelo padrão da conta, por empresa (tipo de equipe) ou por função (insumo de mão de obra
 * do orçamento). Nasceu do Brizz, que lança os diários no Sienge por insumo, como o Tauá. */
export function SiengeLink({ workId }: { workId: string }) {
  const context = usePlanning();
  const { toast } = useToast();
  const {
    state,
    siengeBuildingId,
    siengeAvailable,
    siengeAccount,
    siengeAccountAvailable,
    siengeDailyMode,
    siengeDailyModeAvailable,
    saveSiengeBuilding,
    saveSiengeDailyMode,
  } = useWorkSettings(workId);
  const [modeBusy, setModeBusy] = useState(false);
  const [modeError, setModeError] = useState('');
  const [listing, setListing] = useState<Listing>({ status: 'idle' });
  /** A conta escolhida no seletor; nula segue a conta gravada da obra. */
  const [pickedAccount, setPickedAccount] = useState<SiengeAccount | null>(null);
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** A última conta pedida: uma resposta atrasada da conta anterior não sobrescreve a lista. */
  const requested = useRef<SiengeAccount | null>(null);
  if (context.state !== 'ready' || state.status === 'loading') return null;
  const actor = context.planning.data.users.find(u => u.id === context.actorId);
  const work = context.planning.data.works.find(w => w.id === workId);
  const admin = actor?.role === 'admin';
  const account = pickedAccount ?? siengeAccount;
  const enterprises = listing.status === 'ready' ? listing.enterprises : [];
  const sameAccount = listing.status === 'ready' && listing.account === siengeAccount;
  const linked = sameAccount ? enterprises.find(e => e.id === siengeBuildingId) : undefined;
  const suggestion = work && listing.status === 'ready' ? suggestEnterprise(work.name, enterprises) : null;

  const loadEnterprises = async (target: SiengeAccount) => {
    requested.current = target;
    setListing({ status: 'loading', account: target });
    try {
      const res = await fetch(enterprisesUrl(target), { cache: 'no-store' });
      const body = (await res.json().catch(() => ({}))) as { enterprises?: SiengeEnterprise[]; error?: string };
      if (!res.ok) throw new Error(body.error ?? 'Não foi possível ler os empreendimentos do Sienge.');
      if (requested.current !== target) return;
      const list = body.enterprises ?? [];
      setListing({ status: 'ready', account: target, enterprises: list });
      const preset = (target === siengeAccount ? siengeBuildingId : null) ?? (work ? suggestEnterprise(work.name, list)?.id : undefined);
      setChoice(preset ? String(preset) : '');
    } catch (cause) {
      if (requested.current !== target) return;
      setListing({
        status: 'error',
        account: target,
        message: cause instanceof Error ? cause.message : 'Não foi possível ler os empreendimentos do Sienge.',
      });
    }
  };
  const changeAccount = (next: SiengeAccount) => {
    setPickedAccount(next);
    setChoice('');
    setError('');
    // Com a lista aberta (ou com erro), ela é relida da conta nova; fechada, o botão já lê da conta escolhida.
    if (listing.status !== 'idle') void loadEnterprises(next);
  };
  /** O modo da mão de obra em vigor nesta obra: o escolhido ou o padrão da conta gravada. */
  const crewMode = siengeCrewMode(siengeAccount, siengeDailyMode);
  const changeMode = async (value: string) => {
    const next: SiengeDailyMode | null = isSiengeDailyMode(value) ? value : null;
    setModeBusy(true);
    setModeError('');
    try {
      await saveSiengeDailyMode(next);
      toast({
        title: `Diário de Obra: mão de obra ${SIENGE_DAILY_MODE_LABEL[siengeCrewMode(siengeAccount, next)]}${next === null ? ' (padrão da conta)' : ''}.`,
        tone: 'success',
      });
    } catch (cause) {
      setModeError(cause instanceof Error ? cause.message : 'Não foi possível salvar.');
    } finally {
      setModeBusy(false);
    }
  };
  const persist = async (value: number | null, target: SiengeAccount, success: string) => {
    setBusy(true);
    setError('');
    try {
      await saveSiengeBuilding(value, target);
      toast({ title: success, tone: 'success' });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível salvar.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel p-5" aria-labelledby="sienge-title">
      <div className="flex items-start gap-3">
        <Link2 size={18} className="mt-0.5 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 id="sienge-title" className="text-base font-bold text-slate-900">
            Orçamento do Sienge
          </h2>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="text-sm text-slate-500">O empreendimento do Sienge de onde a Linha de Balanço busca o orçamento desta obra.</p>
            <HelpNote title="Como funciona: orçamento do Sienge" compact>
              <p>
                Liga esta obra a um <strong>empreendimento do Sienge</strong>. Com a ligação feita, a visão Custos do longo prazo ganha o
                caminho <strong>Buscar do Sienge</strong>, que traz o orçamento para apropriar em cada pacote de serviço.
              </p>
              <p>
                A <strong>conta do Sienge</strong> diz em qual Sienge a obra está: o da <strong>ATR</strong> (as obras da ATR) ou o da{' '}
                <strong>Dreamis</strong>, onde fica o Tauá. Os códigos não se misturam entre as contas: escolha a conta antes do
                empreendimento.
              </p>
              <p>
                No Sienge cada obra costuma ter dois empreendimentos, “(ADM)” e “(ENG)”: o orçamento da obra fica no <strong>ENG</strong>.
              </p>
              <p>
                <strong>Mão de obra no Diário de Obra (2.4):</strong> com a obra ligada, o administrador escolhe como a mão de obra do
                diário vai ao Sienge nesta obra. <strong>Por empresa</strong>: uma linha por empresa da lista de presença, como o tipo de
                equipe do Sienge (padrão das obras da ATR). <strong>Por função</strong>: uma linha por função, como o insumo de mão de obra
                do orçamento da obra, somando as empresas (padrão do Tauá, no Sienge da Dreamis; é também como o Brizz lança os diários). O
                equipamento segue o padrão da conta. As ligações se fazem no diário, em “Ligações com o Sienge”.
              </p>
              <p>O sistema só lê o Sienge: nada é alterado lá. Só o administrador escolhe ou troca o empreendimento.</p>
            </HelpNote>
          </div>

          <p className="mt-3 text-sm text-slate-700">
            {siengeBuildingId ? (
              <>
                Ligada ao empreendimento <strong className="tabular-nums">{siengeBuildingId}</strong>
                {siengeAccount !== DEFAULT_SIENGE_ACCOUNT && (
                  <>
                    {' '}
                    do Sienge da <strong>{SIENGE_ACCOUNT_NAME[siengeAccount]}</strong>
                  </>
                )}
                {linked && (
                  <>
                    {' '}
                    · <strong>{linked.name}</strong>
                  </>
                )}
                .
              </>
            ) : (
              <>Esta obra ainda não está ligada ao Sienge: o orçamento entra só por “Colar do orçamento”.</>
            )}
          </p>
          {siengeBuildingId && state.status === 'ready' && (
            <p className="mt-1 text-sm text-slate-700">
              Diário de Obra: a mão de obra vai ao Sienge <strong>{SIENGE_DAILY_MODE_LABEL[crewMode]}</strong>
              {siengeDailyMode === null ? ' (padrão da conta)' : ''}.
            </p>
          )}

          {state.status === 'error' && (
            <div className="mt-3">
              <Callout tone="danger" role="alert">
                Não foi possível ler a configuração. Atualize a página para tentar de novo.
              </Callout>
            </div>
          )}
          {state.status === 'ready' && !siengeAvailable && (
            <div className="mt-3">
              <Callout tone="warning">
                Para ligar a obra ao Sienge, aplique a migração <code>0057_sienge_link.sql</code> no Supabase.
              </Callout>
            </div>
          )}
          {!admin && state.status === 'ready' && siengeAvailable && (
            <p className="mt-2 text-xs text-slate-500">Só o administrador escolhe ou troca o empreendimento.</p>
          )}

          {admin && siengeAvailable && (
            <div className="mt-4 space-y-3">
              <div>
                <label className="block max-w-xs text-xs font-semibold text-slate-600">
                  Conta do Sienge
                  <select
                    className="field mt-1 block w-full"
                    value={account}
                    disabled={busy || listing.status === 'loading'}
                    onChange={event => changeAccount(toSiengeAccount(event.target.value))}
                  >
                    {SIENGE_ACCOUNTS.map(option => (
                      <option key={option} value={option} disabled={option !== DEFAULT_SIENGE_ACCOUNT && !siengeAccountAvailable}>
                        {SIENGE_ACCOUNT_LABEL[option]}
                      </option>
                    ))}
                  </select>
                </label>
                {!siengeAccountAvailable && (
                  <p className="mt-1 text-xs text-slate-500">
                    A conta da Dreamis (Tauá) fica disponível depois da migração <code>0067_sienge_accounts.sql</code>.
                  </p>
                )}
              </div>
              {listing.status !== 'ready' && (
                <button
                  type="button"
                  className="button-ghost"
                  disabled={listing.status === 'loading'}
                  onClick={() => loadEnterprises(account)}
                >
                  {listing.status === 'loading'
                    ? 'Lendo os empreendimentos do Sienge…'
                    : siengeBuildingId
                      ? 'Trocar o empreendimento'
                      : 'Escolher o empreendimento'}
                </button>
              )}
              {listing.status === 'error' && (
                <Callout tone="danger" role="alert">
                  {listing.message}
                </Callout>
              )}
              {listing.status === 'ready' && (
                <form
                  className="flex flex-wrap items-end gap-3"
                  onSubmit={event => {
                    event.preventDefault();
                    const picked = enterprises.find(e => String(e.id) === choice);
                    if (picked)
                      persist(
                        picked.id,
                        listing.account,
                        `Obra ligada ao empreendimento ${picked.id}${accountPhrase(listing.account)} · ${picked.name}.`,
                      );
                  }}
                >
                  <label className="min-w-64 flex-1 text-xs font-semibold text-slate-600">
                    Empreendimento do Sienge
                    <select className="field mt-1 block w-full" value={choice} onChange={event => setChoice(event.target.value)}>
                      <option value="">Escolha…</option>
                      {enterprises.map(e => (
                        <option key={e.id} value={e.id}>
                          {e.name} (código {e.id})
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="submit"
                    className="button"
                    disabled={busy || !choice || (sameAccount && choice === String(siengeBuildingId ?? ''))}
                  >
                    {busy ? 'Salvando…' : 'Salvar'}
                  </button>
                  {siengeBuildingId && (
                    <button
                      type="button"
                      className="button-ghost"
                      disabled={busy}
                      onClick={() => {
                        setChoice('');
                        // O seletor fica na conta da lista aberta; a obra, sem ligação, volta para a ATR.
                        setPickedAccount(listing.account);
                        persist(null, listing.account, 'Ligação com o Sienge desfeita. Os itens de custo já gravados continuam na obra.');
                      }}
                    >
                      Desfazer a ligação
                    </button>
                  )}
                </form>
              )}
              {suggestion && !(sameAccount && suggestion.id === siengeBuildingId) && (
                <p className="text-xs text-slate-500">
                  Pelo nome da obra, o empreendimento parece ser <strong>{suggestion.name}</strong> (código {suggestion.id}). Confira antes
                  de salvar.
                </p>
              )}
              {error && (
                <Callout tone="danger" role="alert">
                  {error}
                </Callout>
              )}
              {siengeBuildingId && (
                <div className="border-t border-slate-100 pt-3">
                  <label className="block max-w-xl text-xs font-semibold text-slate-600">
                    Mão de obra no Diário de Obra (2.4)
                    <select
                      className="field mt-1 block w-full"
                      value={siengeDailyMode ?? ''}
                      disabled={modeBusy || !siengeDailyModeAvailable}
                      onChange={event => void changeMode(event.target.value)}
                    >
                      <option value="">Padrão da conta: {SIENGE_DAILY_MODE_LABEL[SIENGE_DAILY_MODE[siengeAccount]]}</option>
                      {SIENGE_DAILY_MODES.map(mode => (
                        <option key={mode} value={mode}>
                          {mode === 'type' ? 'Por empresa' : 'Por função'}:{' '}
                          {SIENGE_DAILY_MODE_LABEL[mode].replace(/^por (empresa|função), /, '')}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p className="mt-1 text-xs text-slate-500">
                    {siengeDailyModeAvailable ? (
                      <>
                        Por função, cada função da lista de presença vira o insumo de mão de obra do orçamento com o mesmo nome (sem o grupo
                        “Pessoal /”); as outras o administrador liga no diário, em “Ligações com o Sienge”. O equipamento segue o padrão da
                        conta.
                      </>
                    ) : (
                      <>
                        A escolha fica disponível depois da migração <code>0070_sienge_daily_mode.sql</code>.
                      </>
                    )}
                  </p>
                  {modeError && (
                    <div className="mt-2">
                      <Callout tone="danger" role="alert">
                        {modeError}
                      </Callout>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
