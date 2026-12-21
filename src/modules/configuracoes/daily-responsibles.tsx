'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FileCheck, LoaderCircle, RefreshCw } from 'lucide-react';
import type { DailyResponsiblePersonView, DailyResponsiblesResponse } from '@/application/use-cases/daily-responsibles';
import { usePlanning } from '@/modules/planejamento/planning-provider';
import { Callout } from '@/modules/planejamento/ui';
import { HelpNote } from '@/modules/layout/help-note';
import { useToast } from '@/modules/layout/toast';
import {
  DAILY_RESPONSIBLES_ANCHOR,
  hasToggle,
  markedByText,
  profileLabel,
  responsibleCountLabel,
  todayReminderText,
  toggleDisabled,
  type DailyResponsiblesReady,
} from './daily-responsibles-view';

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'unavailable'; message: string }
  /** `loadedAt`: a hora da leitura, para o "Hoje" do rodapé comparar com a mesma fila que veio na resposta. */
  | ({ status: 'ready'; loadedAt: number } & DailyResponsiblesReady);

const URL_BASE = '/api/work-settings/diario-responsaveis';
const FALLBACK = 'Falha na comunicação com o servidor.';

class ResponsiblesError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ResponsiblesError';
  }
}
async function readResponse(res: Response): Promise<DailyResponsiblesResponse> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ResponsiblesError((body as { error?: string }).error ?? FALLBACK, res.status);
  // Sessão vencida: o proxy desvia para o login e a resposta deixa de ser a da rota.
  if (typeof (body as { available?: unknown }).available !== 'boolean')
    throw new ResponsiblesError('Resposta inesperada do servidor. Atualize a página.', res.status);
  return body as DailyResponsiblesResponse;
}
const toState = (body: DailyResponsiblesResponse): State =>
  body.available ? { status: 'ready', loadedAt: Date.now(), ...body } : { status: 'unavailable', message: body.message };
/** A mensagem da rota; sem resposta (sem sinal, servidor fora), a frase de sempre, e não o "Failed to fetch" do navegador. */
const messageOf = (cause: unknown) => (cause instanceof ResponsiblesError && cause.message ? cause.message : FALLBACK);
const rowId = (profileId: string) => `diario-resp-${profileId}`;

/** "Responsáveis pelo Diário de Obra" nas Configurações da obra (20/12/2026, pedido do usuário: "você aperta um botão
 * falando que a pessoa é responsável pelo diário de obra"; modelo aprovado em
 * https://claude.ai/artifact/Dae4xbLonZShWQb1pUBX2r). Quem é responsável recebe um e-mail às 10h e às 15h, nos dias de
 * trabalho da obra, dizendo se o diário do dia foi enviado ao Sienge.
 *
 * Regras do modelo que a tela segue: (1) fica depois do empreendimento do Sienge e marca quem tem a obra e não é
 * Consulta, gravando na hora, como os Locais da obra; (2) lista todo mundo com a obra, e quem não pode enviar o diário
 * aparece apagado com o motivo (quem já estava marcado e perdeu o direito fica com o botão, para alguém desmarcar);
 * (8) obra sem ligação com o Sienge não tem lembrete: o aviso explica e o botão de marcar fica desligado. A rota é
 * `/api/work-settings/diario-responsaveis`, que devolve a seção inteira a cada gravação. */
export function DailyResponsibles({ workId }: { workId: string }) {
  const context = usePlanning();
  const { toast } = useToast();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [saving, setSaving] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const section = useRef<HTMLElement>(null);
  const scrolled = useRef(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${URL_BASE}?workId=${encodeURIComponent(workId)}`, { cache: 'no-store' });
      setState(toState(await readResponse(res)));
    } catch (cause) {
      setState({ status: 'error', message: messageOf(cause) });
    }
  }, [workId]);
  useEffect(() => {
    let active = true;
    fetch(`${URL_BASE}?workId=${encodeURIComponent(workId)}`, { cache: 'no-store' })
      .then(readResponse)
      .then(body => {
        if (active) setState(toState(body));
      })
      .catch(cause => {
        if (active) setState({ status: 'error', message: messageOf(cause) });
      });
    return () => {
      active = false;
    };
  }, [workId]);

  // O alto do Diário (3.4) chega aqui por `#diario-responsaveis`; como a seção só aparece depois que a tela carrega,
  // a rolagem até ela é feita aqui, uma vez, quando a lista chega (como as Versões do sistema).
  const ready = state.status === 'ready';
  useEffect(() => {
    if (!ready || scrolled.current || !section.current) return;
    scrolled.current = true;
    if (window.location.hash === `#${DAILY_RESPONSIBLES_ANCHOR}`) section.current.scrollIntoView({ block: 'start' });
  });

  if (context.state !== 'ready') return null;
  const actor = context.planning.data.users.find(u => u.id === context.actorId);
  if (!actor?.workIds.includes(workId)) return null;

  const retry = async () => {
    setRetrying(true);
    await load();
    setRetrying(false);
  };
  const toggle = async (person: DailyResponsiblePersonView) => {
    setSaving(person.profileId);
    try {
      const res = await fetch(URL_BASE, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workId, profileId: person.profileId, responsible: !person.responsible }),
      });
      setState(toState(await readResponse(res)));
    } catch (cause) {
      toast({
        title: person.responsible ? 'Não foi possível desmarcar o responsável' : 'Não foi possível marcar o responsável',
        description: messageOf(cause),
        tone: 'danger',
      });
      // Recusa de regra (a pessoa perdeu o acesso, a obra perdeu o Sienge): a lista é relida para mostrar o motivo.
      if (cause instanceof ResponsiblesError && cause.status === 400) await load();
    } finally {
      setSaving(null);
    }
  };

  const today = state.status === 'ready' ? todayReminderText(state, new Date(state.loadedAt)) : null;

  return (
    <section
      ref={section}
      id={DAILY_RESPONSIBLES_ANCHOR}
      data-tour="obra-config-diario-responsaveis"
      className="panel scroll-mt-20 p-5"
      aria-labelledby="diario-responsaveis-title"
    >
      <div className="flex items-start gap-3">
        <FileCheck size={18} className="mt-0.5 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 id="diario-responsaveis-title" className="text-base font-bold text-slate-900">
            Responsáveis pelo Diário de Obra
          </h2>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="max-w-3xl text-sm text-slate-500">
              Quem é responsável recebe um lembrete por e-mail às <strong className="text-slate-700">10h</strong> e às{' '}
              <strong className="text-slate-700">15h</strong>, nos dias de trabalho da obra, dizendo se o diário do dia já foi enviado ao
              Sienge. Pode haver mais de um responsável.
            </p>
            <HelpNote title="Como funciona: responsáveis pelo Diário de Obra" compact>
              <p>
                O botão de cada pessoa grava na hora. Marca e desmarca quem tem esta obra e não é Consulta. Só pode ser responsável quem
                pode enviar o diário: tem o <strong>Diário de Obra (3.4)</strong> liberado e não é Consulta. As outras pessoas da obra
                aparecem apagadas, com o motivo.
              </p>
              <p>
                O e-mail sai às <strong>10h</strong> e às <strong>15h</strong> de Brasília, enviado o diário ou não, e o assunto já diz o
                resultado. Ele mostra se o diário de hoje foi enviado ao Sienge (hora, quem enviou e número), ficou em rascunho, não foi
                começado ou foi recusado pelo Sienge, e lista os dias de trabalho dos últimos 7 dias que ficaram sem diário enviado.
              </p>
              <p>
                Só nos dias de trabalho da obra: os dias da semana do calendário da obra (aba 1.1; padrão segunda a sexta), sem os dias sem
                trabalho cadastrados nele e sem os feriados nacionais. Quem é responsável em mais de uma obra recebe um e-mail só por
                horário, com todas elas.
              </p>
              <p>
                Obra sem ligação com o Sienge não tem lembrete, porque o envio do diário está bloqueado nela. Quem perdeu o acesso à obra ou
                o Diário de Obra deixa de receber e pode ser desmarcado aqui.
              </p>
            </HelpNote>
          </div>

          {state.status === 'loading' && (
            <div className="mt-3 space-y-2" role="status" aria-label="Carregando os responsáveis pelo Diário de Obra">
              <div className="skeleton h-4 w-1/3" aria-hidden />
              <div className="skeleton h-4 w-1/2" aria-hidden />
            </div>
          )}
          {state.status === 'error' && (
            <div className="mt-3 space-y-3">
              <Callout tone="danger" role="alert">
                Não foi possível carregar os responsáveis pelo Diário de Obra. {state.message}
              </Callout>
              <button type="button" className="button-ghost" onClick={retry} disabled={retrying}>
                <RefreshCw size={15} aria-hidden />
                {retrying ? 'Tentando…' : 'Tentar de novo'}
              </button>
            </div>
          )}
          {state.status === 'unavailable' && (
            <div className="mt-3">
              <Callout tone="warning">{state.message}</Callout>
            </div>
          )}
          {state.status === 'ready' && (
            <>
              {!state.siengeLinked && (
                <div className="mt-3">
                  <Callout tone="warning">
                    Esta obra não tem lembrete do diário: ela ainda não está ligada a um empreendimento do Sienge, e sem a ligação o diário
                    não é enviado. A ligação é feita pelo administrador em{' '}
                    <a href="#sienge-title" className="text-link">
                      Orçamento do Sienge
                    </a>
                    , acima; depois dela, recarregue a página para marcar os responsáveis.
                  </Callout>
                </div>
              )}
              {!state.canEdit && <p className="mt-3 text-xs text-slate-500">Seu perfil permite apenas consultar os responsáveis.</p>}
              {state.people.length ? (
                <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200">
                  <table className="data-table min-w-[640px]">
                    <thead>
                      <tr>
                        <th scope="col" className="w-[32%]">
                          Pessoa
                        </th>
                        <th scope="col" className="w-[18%]">
                          Perfil
                        </th>
                        <th scope="col" className="w-[26%]">
                          Responsável pelo diário
                        </th>
                        <th scope="col">Marcado por</th>
                      </tr>
                    </thead>
                    <tbody>
                      {state.people.map(person => {
                        const blocked = !!person.block;
                        return (
                          <tr key={person.profileId} className={blocked ? 'bg-slate-50' : undefined}>
                            <th scope="row" id={rowId(person.profileId)} className={`align-middle ${blocked ? 'text-slate-600' : ''}`}>
                              {person.name.trim() || 'Sem nome'}
                            </th>
                            <td className={`align-middle ${blocked ? 'text-slate-600' : 'text-slate-700'}`}>{profileLabel(person.role)}</td>
                            <td className="align-middle">
                              {hasToggle(person) ? (
                                <>
                                  <ResponsibleToggle
                                    on={person.responsible}
                                    busy={saving === person.profileId}
                                    disabled={toggleDisabled(person, state, saving !== null)}
                                    describedBy={rowId(person.profileId)}
                                    onClick={() => void toggle(person)}
                                  />
                                  {blocked && <p className="mt-1 text-xs text-slate-600">{person.blockText}</p>}
                                </>
                              ) : (
                                <span className="text-xs text-slate-600">{person.blockText}</span>
                              )}
                            </td>
                            <td className="align-middle text-xs text-slate-600">{markedByText(person, new Date(state.loadedAt))}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="mt-3 text-sm text-slate-700">Ninguém tem acesso a esta obra.</p>
              )}
              <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-[13px] text-slate-600">
                <p>
                  <strong className="text-slate-800">{responsibleCountLabel(state.count)}</strong> nesta obra
                </p>
                <p>
                  Dias do lembrete: <strong className="text-slate-800">{state.calendarLabel}</strong> (calendário da obra, aba 1.1), sem os
                  feriados nacionais
                </p>
                {today && <p>{today}</p>}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

/** O botão de cada pessoa: um `button` com `aria-pressed`, o trilho e o texto do estado ("Responsável" / "Não é
 * responsável"), com 44 px de altura para o dedo. O nome da pessoa (o cabeçalho da linha) entra como descrição. */
function ResponsibleToggle({
  on,
  busy,
  disabled,
  describedBy,
  onClick,
}: {
  on: boolean;
  busy: boolean;
  disabled: boolean;
  describedBy: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-tour="obra-config-diario-responsavel-botao"
      aria-pressed={on}
      aria-describedby={describedBy}
      aria-busy={busy || undefined}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex min-h-11 items-center gap-2.5 rounded-full border py-1 pl-1.5 pr-3.5 text-[13px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
        on
          ? 'border-primary bg-primary-soft text-primary-ink enabled:hover:bg-brand-100'
          : 'border-slate-300 bg-white text-slate-700 enabled:hover:bg-slate-50'
      }`}
    >
      <span
        aria-hidden
        className={`flex h-6 w-10 shrink-0 items-center rounded-full p-[3px] transition-colors ${on ? 'justify-end bg-primary' : 'justify-start bg-slate-300'}`}
      >
        <span className="h-[18px] w-[18px] rounded-full bg-white shadow-sm" />
      </span>
      {on ? 'Responsável' : 'Não é responsável'}
      {busy && <LoaderCircle size={14} className="animate-spin" aria-hidden />}
    </button>
  );
}
