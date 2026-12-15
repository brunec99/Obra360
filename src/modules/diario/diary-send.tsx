'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, LoaderCircle, Send, TriangleAlert, X } from 'lucide-react';
import { DAILY_LIMITS, type DailySupport } from '@/domain/daily-report';
import { CREW_SUGGESTION_REASON, suggestCrewTypes } from '@/domain/sienge-crew-match';
import {
  excludedWarning,
  normalizeSiengeUserCode,
  resolveCrewLink,
  WILDCARD_CREW_COMPANY,
  wildcardCrewTypeId,
  wildcardOption,
  type SiengeUserCheck,
} from '@/domain/sienge-daily-report';
import { headcountKey } from '@/domain/headcount';
import { SIENGE_ACCOUNT_NAME } from '@/domain/sienge-account';
import { checkSiengeUserCode, errorMessage } from './api';
import type { Conference, DiarySideCommand } from './diary-model';
import { Hint, inputClass } from './diary-sections';

/* A conferência antes do envio (o que vai ao Sienge, os bloqueios e os avisos), o diálogo que conduz o envio
 * e o painel "Ligações com o Sienge". No protótipo este lugar mostrava o JSON de cada rota; na tela real, o
 * que a pessoa confere é o resumo. */

export const LOCK_TEXT =
  'Depois de enviado, o diário fica travado. Clima, jornada, pluviométrico e observações só mudam se um administrador excluir o diário do Sienge e reabrir.';

const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`;

/** `histogramHref` é a lista de presença do dia: quando falta mão de obra (04/12/2026), o motivo leva até ela. */
export function ConferencePanel({
  data,
  extraBlocking = [],
  histogramHref,
}: {
  data: Conference;
  extraBlocking?: string[];
  histogramHref?: string;
}) {
  const blocking = [...extraBlocking, ...data.build.blocking];
  // A caixa de quem fica de fora (regra 11) já traz os nomes e as quantidades: o mesmo aviso sai da lista.
  const repeated = data.excluded ? excludedWarning(data.build.excluded, data.resourceMode ? 'resource' : 'type') : null;
  const warnings = data.build.warnings.filter(message => message !== repeated);
  const row = 'flex items-baseline justify-between gap-3 border-t border-slate-100 py-1.5 first:border-t-0';
  return (
    <div className="grid gap-3 text-sm">
      {(blocking.length > 0 || warnings.length > 0) && (
        <ul className="grid gap-1.5">
          {blocking.map(message => (
            <li key={message} className="rounded-lg border border-danger-ring bg-danger-soft px-3 py-2 text-rose-800">
              {message}
              {histogramHref && message === data.crewsMissing && (
                <Link href={histogramHref} className="mt-1 block font-semibold underline">
                  Abrir a lista de presença do dia
                </Link>
              )}
            </li>
          ))}
          {warnings.map(message => (
            <li key={message} className="rounded-lg border border-warning-ring bg-warning-soft px-3 py-2 text-amber-900">
              {message}
            </li>
          ))}
        </ul>
      )}
      {blocking.length === 0 && warnings.length === 0 && (
        <p className="rounded-lg border border-success-ring bg-success-soft px-3 py-2 text-emerald-800">Tudo certo para enviar.</p>
      )}
      {/* Quem fica de fora do Sienge (14/12/2026, regra 11): aqui só o aviso; a marcação "Enviar mesmo assim" fica no
          diálogo do envio. */}
      {data.excluded && (
        <p className="rounded-lg border border-warning-ring bg-warning-soft px-3 py-2 text-amber-900">
          <b>{data.excluded.title}</b> {data.excluded.detail}
        </p>
      )}
      <dl className="tabular-nums">
        <div className={row}>
          <dt className="text-slate-500">Turnos</dt>
          <dd className="text-right font-medium text-slate-800">
            {data.shifts.length === 0
              ? 'Nenhum'
              : data.shifts.map(shift => (
                  <span key={shift.label} className="block">
                    {shift.label} · {shift.hours} · {shift.weather}
                  </span>
                ))}
          </dd>
        </div>
        <div className={row}>
          <dt className="text-slate-500">Pluviométrico</dt>
          <dd className="font-medium text-slate-800">
            {data.rainfall === null ? 'Não informado' : `${String(data.rainfall).replace('.', ',')} mm`}
          </dd>
        </div>
        <div className={row}>
          <dt className="text-slate-500">Atividades</dt>
          <dd className="font-medium text-slate-800">{data.tasks}</dd>
        </div>
        {/* Regra 12 (14/12/2026): as listas de presença do dia, para quem envia ver se a da tarde já entrou. */}
        {data.presence && (
          <div className={row}>
            <dt className="text-slate-500">Lista de presença</dt>
            <dd className="text-right font-medium text-slate-800">
              {data.presence.map(line => (
                <span key={line} className="block">
                  {line}
                </span>
              ))}
            </dd>
          </div>
        )}
        <div className={row}>
          <dt className="text-slate-500">Mão de obra</dt>
          <dd className="text-right font-medium text-slate-800">
            {count(data.people, 'pessoa', 'pessoas')}
            {/* Regra 10: cada empresa diz se vai no coringa ou se não segue; a que vai pela ligação ou pelo nome, nada. */}
            {data.companies.map(company => (
              <span
                key={company.company}
                className={`block text-xs font-normal ${company.via === 'link' || company.via === 'name' ? 'text-slate-500' : 'text-warning'}`}
              >
                {company.company}: {company.quantity}
                {company.via === 'wildcard'
                  ? ' (vai no coringa)'
                  : company.via === 'excluded'
                    ? data.resourceMode
                      ? ' (não segue: sem insumo no Sienge)'
                      : ' (não segue: sem tipo de equipe)'
                    : ''}
              </span>
            ))}
          </dd>
        </div>
        <div className={row}>
          <dt className="text-slate-500">Equipamentos</dt>
          <dd className="font-medium text-slate-800">{data.equipments}</dd>
        </div>
        <div className={row}>
          <dt className="text-slate-500">Ocorrências</dt>
          <dd className="font-medium text-slate-800">{data.events}</dd>
        </div>
        <div className={row}>
          <dt className="text-slate-500">Observações</dt>
          <dd className="font-medium text-slate-800">{data.hasNotes ? 'Sim' : 'Não'}</dd>
        </div>
        <div className={row}>
          <dt className="text-slate-500">Fotos a enviar</dt>
          <dd className="text-right font-medium text-slate-800">
            {data.photos.toSend}
            {data.photos.toSend > 0 && (
              <span className="block text-xs font-normal text-slate-500">
                {data.photos.withLocal} com local do Sienge · {data.photos.withoutLocal} sem (fora do Relatório Fotográfico)
              </span>
            )}
            {data.photos.alreadySent > 0 && (
              <span className="block text-xs font-normal text-slate-500">{data.photos.alreadySent} já no Sienge</span>
            )}
          </dd>
        </div>
      </dl>
    </div>
  );
}

export type SendStep =
  | { step: 'review' }
  | { step: 'sending' }
  | { step: 'photos'; current: number; total: number }
  | { step: 'done'; siengeId: number | null; photos: number; failed: number }
  /** `retry`: a recusa pede uma nova conferência (a lista de presença mudou e há quem fique de fora): o diálogo
   * oferece "Conferir de novo", com a marcação "Enviar mesmo assim" desfeita (regra 11). */
  | { step: 'error'; message: string; blocking: string[]; retry?: boolean };

/** O diálogo do envio: conferência, confirmação e progresso ("Foto 2 de 5"). É um `<dialog>` modal, como a
 * confirmação do sistema; durante o envio não fecha. Com gente de fora do Sienge (14/12/2026, regra 11), o envio só
 * libera com "Enviar mesmo assim" marcado, e a marcação vale para aquele grupo: se a lista muda, desmarca. */
export function SendDialog({
  state,
  data,
  histogramHref,
  extraBlocking,
  onConfirm,
  onReview,
  onClose,
}: {
  state: SendStep;
  data: Conference;
  histogramHref?: string;
  extraBlocking: string[];
  onConfirm: (options: { confirmExcluded: boolean }) => void;
  /** Volta à conferência depois de uma recusa com `retry`. */
  onReview: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [confirmedFor, setConfirmedFor] = useState<string | null>(null);
  const working = state.step === 'sending' || state.step === 'photos';
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);
  const blocked = extraBlocking.length + data.build.blocking.length > 0;
  const excluded = data.excluded;
  const confirmed = excluded !== null && confirmedFor === excluded.key;
  return (
    <dialog
      ref={dialog}
      aria-labelledby="diario-envio-titulo"
      onCancel={event => {
        event.preventDefault();
        if (!working) onClose();
      }}
      className="m-auto max-h-[92dvh] w-[min(32rem,94vw)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-0 shadow-xl backdrop:bg-slate-900/55"
    >
      <div className="grid gap-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <h2 id="diario-envio-titulo" className="text-base font-bold text-slate-900">
            {state.step === 'done' ? 'Diário enviado' : 'Conferir e enviar ao Sienge'}
          </h2>
          {!working && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"
            >
              <X size={18} aria-hidden />
            </button>
          )}
        </div>
        {state.step === 'review' && (
          <>
            <ConferencePanel data={data} extraBlocking={extraBlocking} histogramHref={histogramHref} />
            {excluded && !blocked && (
              <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-warning-ring bg-white px-3 py-2 text-sm font-semibold text-amber-900">
                <input
                  type="checkbox"
                  required
                  className="h-5 w-5 shrink-0 accent-[var(--color-warning)]"
                  checked={confirmed}
                  onChange={event => setConfirmedFor(event.target.checked ? excluded.key : null)}
                />
                {excluded.confirmLabel}
              </label>
            )}
            <p className="callout callout-warning">{LOCK_TEXT}</p>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="button-ghost min-h-11" onClick={onClose}>
                Voltar ao diário
              </button>
              <button
                type="button"
                className="button min-h-11"
                disabled={blocked || (excluded !== null && !confirmed)}
                onClick={() => onConfirm({ confirmExcluded: confirmed })}
              >
                <Send size={16} aria-hidden /> Enviar ao Sienge
              </button>
            </div>
          </>
        )}
        {working && (
          <p role="status" className="flex items-center gap-2 text-sm font-semibold text-primary-ink">
            <LoaderCircle size={18} className="animate-spin" aria-hidden />
            {state.step === 'sending' ? 'Criando o diário no Sienge…' : `Foto ${state.current} de ${state.total}…`}
          </p>
        )}
        {state.step === 'done' && (
          <>
            <p role="status" className="callout callout-success flex items-start gap-2">
              <Check size={18} className="mt-0.5 shrink-0" aria-hidden />
              <span>
                {state.siengeId === null ? 'O diário está no Sienge.' : `O diário está no Sienge com o número ${state.siengeId}.`}
                {state.photos > 0 && ` ${count(state.photos - state.failed, 'foto enviada', 'fotos enviadas')}.`}
              </span>
            </p>
            {state.failed > 0 && (
              <p role="alert" className="callout callout-danger">
                {count(state.failed, 'foto não foi', 'fotos não foram')} ao Sienge. Cada uma mostra o motivo e o botão “Tentar de novo” na
                seção Fotos. O diário não é enviado de novo.
              </p>
            )}
            <div className="flex justify-end">
              <button type="button" className="button min-h-11" onClick={onClose}>
                Fechar
              </button>
            </div>
          </>
        )}
        {state.step === 'error' && (
          <>
            <div role="alert" className="callout callout-danger">
              <p className="flex items-start gap-2 font-semibold">
                <TriangleAlert size={18} className="mt-0.5 shrink-0" aria-hidden /> O diário não foi enviado.
              </p>
              <p className="mt-1">{state.message}</p>
              {state.blocking.some(message => message !== state.message) && (
                <ul className="mt-1 list-disc pl-5">
                  {state.blocking
                    .filter(message => message !== state.message)
                    .map(message => (
                      <li key={message}>{message}</li>
                    ))}
                </ul>
              )}
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="button-ghost min-h-11" onClick={onClose}>
                Voltar ao diário
              </button>
              {state.retry && (
                <button
                  type="button"
                  className="button min-h-11"
                  onClick={() => {
                    setConfirmedFor(null);
                    onReview();
                  }}
                >
                  Conferir de novo
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}

/* ---------- Ligações com o Sienge ---------- */

/** Ligar o login do Sienge como no formulário de compras: a pessoa digita, o servidor confere no Sienge e
 * mostra o NOME do dono, e só "Sim, sou eu" grava. A confirmação existe porque ligar o login de outra pessoa
 * assinaria os diários no nome dela sem erro em lugar nenhum. O "Sou eu" das sugestões já mostra o nome. */
function SiengeUserLink({
  workId,
  matches = [],
  placeholder,
  onCommand,
}: {
  /** A obra aberta: o login é conferido no Sienge da conta dela (05/12/2026). */
  workId: string;
  matches?: { code: string; name: string }[];
  placeholder: string;
  onCommand: (command: DiarySideCommand) => void;
}) {
  const [code, setCode] = useState('');
  const [check, setCheck] = useState<SiengeUserCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const clean = normalizeSiengeUserCode(code);
  const verify = async (live = false) => {
    setBusy(true);
    setError('');
    try {
      setCheck(await checkSiengeUserCode(clean, live, workId));
    } catch (cause) {
      setCheck(null);
      setError(errorMessage(cause, 'Não foi possível conferir o usuário no Sienge agora.'));
    } finally {
      setBusy(false);
    }
  };
  const confirm = (value: string) => {
    onCommand({ type: 'set_sienge_user', code: value });
    setCode('');
    setCheck(null);
  };
  return (
    <div className="grid gap-2">
      {matches.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {matches.map(match => (
            <button key={match.code} type="button" className="button-secondary min-h-11" onClick={() => confirm(match.code)}>
              <Check size={16} aria-hidden />
              Sou eu: {match.name} ({match.code})
            </button>
          ))}
        </div>
      )}
      <form
        className="flex flex-wrap gap-2"
        onSubmit={event => {
          event.preventDefault();
          if (clean && !busy) void verify();
        }}
      >
        <input
          className={`${inputClass} min-w-0 flex-1 basis-48`}
          aria-label="Seu usuário no Sienge"
          placeholder={placeholder}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          maxLength={DAILY_LIMITS.siengeUserCode}
          value={code}
          onChange={event => {
            setCode(event.target.value);
            setCheck(null);
            setError('');
          }}
        />
        <button type="submit" className="button min-h-11" disabled={!clean || busy}>
          {busy && <LoaderCircle size={16} className="animate-spin" aria-hidden />}
          Conferir
        </button>
      </form>
      {error && <Hint tone="warning">{error}</Hint>}
      {check && (
        <div role="status" className="grid gap-2">
          <p className="text-sm">{check.message}</p>
          {check.state === 'found' && (
            <button type="button" className="button min-h-11 justify-self-start" onClick={() => confirm(check.code)}>
              <Check size={16} aria-hidden />
              Sim, sou eu
            </button>
          )}
          {(check.state === 'not_found' || check.state === 'inactive') && (
            <button
              type="button"
              className="button-secondary min-h-11 justify-self-start"
              disabled={busy}
              onClick={() => void verify(true)}
            >
              Verificar de novo
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Aviso no alto do diário enquanto a pessoa não ligou o usuário dela do Sienge. Ligar é obrigatório para
 * enviar (24/11/2026): sem o código, o Sienge gravaria o usuário da integração (SIENGEAPI) como responsável
 * de todos os diários. Oferece "Sou eu" com os usuários do Sienge que parecem ser dela. */
export function SiengeUserPrompt({
  workId,
  support,
  onCommand,
}: {
  workId: string;
  support: DailySupport;
  onCommand: (command: DiarySideCommand) => void;
}) {
  const matches = support.siengeUserMatches ?? [];
  const other = (support.siengeAccount ?? 'atr') !== 'atr';
  return (
    <section className="callout callout-warning grid gap-3" aria-labelledby="diario-usuario-sienge">
      <div className="grid gap-1">
        <h2 id="diario-usuario-sienge" className="text-sm font-bold">
          Ligue seu usuário do Sienge
        </h2>
        <p className="text-sm">
          {other
            ? `Esta obra fica no Sienge da ${SIENGE_ACCOUNT_NAME[support.siengeAccount]}: é o login com que você entra nesse Sienge, que pode ser diferente do da ATR.`
            : 'É o login com que você entra no Sienge.'}{' '}
          Ele vai como responsável de cada diário que você enviar, e sem ele o envio fica bloqueado. Você faz isso uma vez só.
        </p>
      </div>
      <SiengeUserLink
        workId={workId}
        matches={matches}
        placeholder={matches.length ? 'Ou digite o seu login' : 'Ex.: MARIA.SILVA'}
        onCommand={onCommand}
      />
    </section>
  );
}

/** Campo que só grava ao sair dele (ou no Enter): o código é digitado inteiro antes de virar comando. */
function CommitInput({
  value,
  onCommit,
  ...props
}: { value: string; onCommit: (value: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft.trim() !== value) onCommit(draft.trim());
    setDraft(null);
  };
  return (
    <input
      {...props}
      className={inputClass}
      value={draft ?? value}
      onChange={event => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={event => {
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
    />
  );
}

/* "Ligar agora" no aviso do topo (14/12/2026, regra 7): abre o painel e leva à linha da empresa. */
export const LINKS_PANEL_ID = 'diario-ligacoes';
export const linkRowId = (company: string) => `diario-ligacao-${headcountKey(company).replace(/[^a-z0-9]+/g, '-')}`;
/** Abre "Ligações com o Sienge", rola até a linha da empresa e põe o foco no primeiro "Confirmar" (ou na lista). Sem
 * a linha (lista do Sienge não carregada), fica no painel aberto. */
export function openLinkRow(company: string) {
  const panel = document.getElementById(LINKS_PANEL_ID);
  if (panel instanceof HTMLDetailsElement) panel.open = true;
  requestAnimationFrame(() => {
    const target = document.getElementById(linkRowId(company)) ?? panel;
    if (!target) return;
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const focus = target.querySelector<HTMLElement>('[data-link-focus]') ?? target.querySelector<HTMLElement>('select, button');
    focus?.focus({ preventScroll: true });
  });
}

/** Uma empresa (ou função) em "Ligações com o Sienge". Com ligação feita à mão, a lista mostra a ligação, como antes.
 * Sem ligação (14/12/2026, regras 1 a 3): os tipos de equipe parecidos, cada um com "Confirmar" (nada liga sozinho e,
 * com mais de um, nenhum vem marcado), e a lista inteira como "Outro…"; sem parecido, o que fazer no Sienge. */
function CompanyLinkRow({
  company,
  support,
  wildcardActive,
  onCommand,
}: {
  company: string;
  support: DailySupport;
  /** Há coringa válido: a empresa sem ligação vai nele até alguém ligar. */
  wildcardActive: boolean;
  onCommand: (command: DiarySideCommand) => void;
}) {
  const resourceMode = support.dailyMode === 'resource';
  const linked = support.companyLinks.find(link => link.companyKey === headcountKey(company))?.crewTypeId ?? null;
  /** Ligação feita à mão a um insumo que não está na lista de mão de obra (08/12/2026): o Sienge recusaria. */
  const invalid = resolveCrewLink(company, support.companyLinks, support.crewTypes, support.dailyMode).invalid;
  const suggestions = linked === null ? suggestCrewTypes(company, support.crewTypes, support.companyLinks) : [];
  const link = (crewTypeId: number | null) => onCommand({ type: 'link_company', company, crewTypeId });
  const select = (
    <select
      className={`${inputClass}${invalid !== null ? ' border-warning-ring bg-warning-soft' : ''}`}
      aria-label={resourceMode ? `Insumo de mão de obra do Sienge para ${company}` : `Tipo de equipe do Sienge para ${company}`}
      value={linked ?? ''}
      onChange={event => link(event.target.value ? Number(event.target.value) : null)}
    >
      <option value="">{suggestions.length > 0 ? 'Outro…' : resourceMode ? 'Sem insumo' : 'Sem tipo de equipe'}</option>
      {invalid !== null && <option value={invalid}>Cód. {invalid} (não é mão de obra do orçamento: troque)</option>}
      {support.crewTypes.map(type => (
        <option key={type.id} value={type.id}>
          {type.label}
        </option>
      ))}
    </select>
  );
  if (linked !== null)
    return (
      <div id={linkRowId(company)} className="grid scroll-mt-36 grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-2">
        <span className="min-w-0 truncate text-sm text-slate-700">{company}</span>
        {select}
      </div>
    );
  const kind = resourceMode ? 'insumo de mão de obra' : 'tipo de equipe';
  return (
    <div
      id={linkRowId(company)}
      className="grid scroll-mt-36 gap-2 rounded-lg border border-warning-ring p-3 focus-within:border-primary"
      role="group"
      aria-label={`${company}: sem ligação com o Sienge`}
    >
      <p className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
        <span className="min-w-0 font-semibold text-slate-800">{company}</span>
        <span className="text-xs text-warning">sem ligação</span>
      </p>
      {suggestions.length > 0 ? (
        <ul className="grid gap-1.5" aria-label={`Parecidos no Sienge com ${company}`}>
          {suggestions.map((suggestion, index) => (
            <li key={suggestion.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-slate-50 py-1 pl-3 pr-1">
              <span className="min-w-0 flex-1 text-sm text-slate-800">
                <b>{suggestion.label}</b> <span className="text-xs text-slate-500">· {CREW_SUGGESTION_REASON[suggestion.reason]}</span>
              </span>
              <button
                type="button"
                className="button-secondary min-h-11"
                data-link-focus={index === 0 ? '' : undefined}
                aria-label={`Confirmar ${suggestion.label} para ${company}`}
                onClick={() => link(suggestion.id)}
              >
                <Check size={16} aria-hidden /> Confirmar
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Hint tone="warning">
          Nenhum {resourceMode ? 'insumo' : 'tipo'} parecido no Sienge: cadastre o {kind} lá e volte aqui.{' '}
          {wildcardActive ? 'Até lá, vai no coringa.' : 'Até lá, a mão de obra dela não segue.'}
        </Hint>
      )}
      {select}
    </div>
  );
}

/** O coringa da conta (14/12/2026, regra 4): o tipo de equipe (ou insumo) que recebe, em último caso, quem não tem
 * ligação nem nome igual no Sienge. Gravado como a ligação da "empresa" `WILDCARD_CREW_COMPANY`. */
function WildcardSelect({ support, onCommand }: { support: DailySupport; onCommand: (command: DiarySideCommand) => void }) {
  const resourceMode = support.dailyMode === 'resource';
  const current = wildcardCrewTypeId(support.companyLinks);
  const option = wildcardOption(support.companyLinks, support.crewTypes);
  return (
    <div className="grid gap-1.5 border-t border-slate-100 pt-3">
      <label className="grid gap-1 text-sm font-semibold text-slate-800">
        {resourceMode ? 'Insumo coringa (último caso)' : 'Tipo de equipe coringa (último caso)'}
        <select
          className={`${inputClass}${option && !option.valid ? ' border-warning-ring bg-warning-soft' : ''}`}
          value={current ?? ''}
          onChange={event =>
            onCommand({
              type: 'link_company',
              company: WILDCARD_CREW_COMPANY,
              crewTypeId: event.target.value ? Number(event.target.value) : null,
            })
          }
        >
          <option value="">Sem coringa</option>
          {option && !option.valid && <option value={option.id}>Cód. {option.id} (não vale: troque)</option>}
          {support.crewTypes.map(type => (
            <option key={type.id} value={type.id}>
              {type.label}
            </option>
          ))}
        </select>
      </label>
      <Hint>
        Recebe a {resourceMode ? 'função' : 'empresa'} sem ligação e sem nome igual no Sienge. Os nomes vão nas observações do diário. Vale
        para todas as obras da conta.
      </Hint>
      {option && !option.valid && (
        <Hint tone="warning">
          {resourceMode
            ? `O coringa escolhido (cód. ${option.id}) não é insumo de mão de obra do orçamento desta obra: aqui ele não vale, e quem não tem ligação não segue. Escolha outro.`
            : `O coringa escolhido (cód. ${option.id}) não está mais ativo no Sienge: não vale, e quem não tem ligação não segue. Escolha outro.`}
        </Hint>
      )}
    </div>
  );
}

export function LinksPanel({
  workId,
  support,
  companies,
  canAdmin,
  settingsHref,
  onCommand,
}: {
  workId: string;
  support: DailySupport;
  /** Empresas cujo nome não bate com um tipo de equipe do Sienge (nas obras da Dreamis, funções sem insumo de mão de
   * obra com o mesmo nome): as do dia e, desde 14/12/2026, as sem ligação dos últimos 30 dias (`companiesToLink`). O
   * coringa não entra: ele tem a lista própria no fim. */
  companies: string[];
  canAdmin: boolean;
  settingsHref: string;
  onCommand: (command: DiarySideCommand) => void;
}) {
  const unlinkedLocals = support.locals.filter(local => local.siengeSiteId === null).length;
  const resourceMode = support.dailyMode === 'resource';
  const linkOf = (company: string) => support.companyLinks.find(link => link.companyKey === headcountKey(company))?.crewTypeId ?? null;
  /** Ligação feita à mão a um insumo que não está na lista de mão de obra (08/12/2026): o Sienge recusaria. */
  const invalidOf = (company: string) => resolveCrewLink(company, support.companyLinks, support.crewTypes, support.dailyMode).invalid;
  // O coringa não é pendência (regra 4): só as empresas sem ligação contam.
  const missing =
    (support.siengeUserCode ? 0 : 1) +
    unlinkedLocals +
    (canAdmin ? companies.filter(company => linkOf(company) === null || invalidOf(company) !== null).length : 0);
  const wildcardActive = wildcardOption(support.companyLinks, support.crewTypes)?.valid === true;
  return (
    <details id={LINKS_PANEL_ID} className="panel group min-w-0 scroll-mt-36">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-bold text-slate-900 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">Ligações com o Sienge</span>
        {missing > 0 && (
          <span className="rounded-full border border-warning-ring bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning">
            {count(missing, 'pendente', 'pendentes')}
          </span>
        )}
        <ChevronDown size={18} className="shrink-0 text-slate-400 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="grid gap-5 border-t border-slate-100 p-4">
        <div className="grid gap-2">
          <h3 className="text-sm font-semibold text-slate-800">Seu usuário no Sienge</h3>
          <p className="text-sm text-slate-700">
            {support.siengeUserCode ? (
              <>
                Ligado: <b>{support.siengeUserCode}</b>
              </>
            ) : (
              'Ainda não ligado.'
            )}
          </p>
          <SiengeUserLink
            workId={workId}
            placeholder={support.siengeUserCode ? 'Trocar por outro login' : 'Ex.: MARIA.SILVA'}
            onCommand={onCommand}
          />
          <Hint>
            {(support.siengeAccount ?? 'atr') === 'atr'
              ? 'É o login com que você entra no Sienge.'
              : `É o login com que você entra no Sienge da ${SIENGE_ACCOUNT_NAME[support.siengeAccount]}, guardado à parte do login da ATR.`}{' '}
            Vai como responsável do diário e fica guardado no seu cadastro. Sem ele o envio fica bloqueado.
          </Hint>
        </div>

        <div className="grid gap-2">
          <h3 className="text-sm font-semibold text-slate-800">Locais</h3>
          {support.sites === null && (
            <Hint tone="warning">
              Não foi possível ler os locais do Sienge agora. Informe o código do local no Sienge à mão ou tente de novo mais tarde.
            </Hint>
          )}
          {support.locals.length === 0 ? (
            <Hint>
              Esta obra ainda não tem locais.{' '}
              <Link href={settingsHref} className="text-link">
                Cadastrar em Configurações da obra
              </Link>
            </Hint>
          ) : (
            support.locals.map(local => (
              <div key={local.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-2">
                <span className="min-w-0 truncate text-sm text-slate-700">{local.name}</span>
                {support.sites ? (
                  <select
                    className={inputClass}
                    aria-label={`Local do Sienge para ${local.name}`}
                    value={local.siengeSiteId ?? ''}
                    onChange={event =>
                      onCommand({
                        type: 'link_local',
                        workId,
                        localId: local.id,
                        siengeSiteId: event.target.value ? Number(event.target.value) : null,
                      })
                    }
                  >
                    <option value="">Sem ligação</option>
                    {local.siengeSiteId !== null && !support.sites.some(site => site.id === local.siengeSiteId) && (
                      <option value={local.siengeSiteId}>Código {local.siengeSiteId}</option>
                    )}
                    {support.sites.map(site => (
                      <option key={site.id} value={site.id}>
                        {site.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <CommitInput
                    type="number"
                    inputMode="numeric"
                    min={1}
                    step={1}
                    placeholder="Código"
                    aria-label={`Código do local no Sienge para ${local.name}`}
                    value={local.siengeSiteId === null ? '' : String(local.siengeSiteId)}
                    onCommit={text => {
                      const code = Math.trunc(Number(text));
                      onCommand({ type: 'link_local', workId, localId: local.id, siengeSiteId: text && code >= 1 ? code : null });
                    }}
                  />
                )}
              </div>
            ))
          )}
          <Hint>Atividade e foto só levam o local ao Sienge quando ele está ligado aqui.</Hint>
        </div>

        {canAdmin && (
          <div className="grid gap-2">
            <h3 className="text-sm font-semibold text-slate-800">{resourceMode ? 'Funções' : 'Empresas'}</h3>
            {companies.length === 0 ? (
              <Hint>
                {resourceMode
                  ? 'Todas as funções do dia já têm insumo de mão de obra no Sienge.'
                  : 'Todas as empresas do dia já têm tipo de equipe no Sienge.'}
              </Hint>
            ) : support.crewTypes.length === 0 ? (
              <Hint tone="warning">
                {resourceMode
                  ? 'Os insumos de mão de obra do orçamento não foram carregados. Abra o diário com sinal para ligar as funções.'
                  : 'Os tipos de equipe do Sienge não foram carregados. Abra o diário com sinal para ligar as empresas.'}
              </Hint>
            ) : (
              companies.map(company => (
                <CompanyLinkRow
                  key={headcountKey(company)}
                  company={company}
                  support={support}
                  wildcardActive={wildcardActive}
                  onCommand={onCommand}
                />
              ))
            )}
            {companies.some(company => invalidOf(company) !== null) && (
              <Hint tone="warning">
                Função ligada a um insumo que o Sienge não aceita como mão de obra (não é de mão de obra no orçamento da obra, ou saiu
                dele): o envio fica bloqueado até trocar a ligação.
              </Hint>
            )}
            <Hint>
              {resourceMode
                ? `A ligação vale para todas as obras do Sienge da ${SIENGE_ACCOUNT_NAME[support.siengeAccount]} que mandam a mão de obra por função. A mão de obra vai por função, somando as empresas, como o insumo de mão de obra do orçamento com o mesmo nome (sem o grupo “Pessoal /”); função sem insumo ${wildcardActive ? 'vai no coringa' : 'não segue'}.`
                : `A ligação vale para todas as obras. Empresa sem tipo de equipe ${wildcardActive ? 'vai no coringa' : 'não segue na mão de obra do Sienge'}.`}
            </Hint>
            {/* Mesmo sem empresa a ligar, o coringa fica à mão (regra 4); sem a lista do Sienge não há o que escolher. */}
            {support.crewTypes.length > 0 && <WildcardSelect support={support} onCommand={onCommand} />}
          </div>
        )}
      </div>
    </details>
  );
}
