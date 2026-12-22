'use client';
import { useMemo, useState } from 'react';
import { Eye, EyeOff, Lock, RotateCcw, Trash2 } from 'lucide-react';
import { LOB_LIMITS, baselineFinishDate, lobSpan, workdayDelta, type LobCommand, type LobData } from '@/domain/lob';
import { Drawer } from '@/modules/layout/drawer';
import { useConfirm } from '@/modules/layout/confirm';
import { useToast } from '@/modules/layout/toast';
import { usePlanning } from '@/modules/planejamento/planning-provider';
import { formatDate, formatTimestamp } from '@/shared/format';
import { performanceBaseline } from '@/domain/lob-performance';

/** Gaveta "Linhas de base" da Linha de Balanço (regras 10 e 18): a lista das fotos do cronograma,
 * manuais e automáticas (gravadas antes de cada lançamento), com Comparar (sobrepõe no gráfico),
 * Restaurar (devolve as datas) e Excluir, mais o formulário da linha de base nova.
 *
 * Referência dos indicadores (16/12/2026, regra 9 do modelo da Giovanna): a linha de base travada com cadeado, a que
 * IDP, Curva S, dashboards, PDF, Claudia e o resumo de sábado usam. Fica no alto da lista, não pode ser excluída e
 * troca por "Tornar referência", com confirmação (a troca entra no Histórico). Sem nenhuma marcada, o sistema usa a
 * manual mais recente, como antes, e a lista diz qual é. Sem nenhuma manual a obra fica sem IDP (22/12/2026). */

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const errorMessage = (error: unknown) => (error instanceof Error && error.message ? error.message : 'Falha na comunicação com o servidor.');
const drawerFooter = 'sticky bottom-0 -mx-5 -mb-4 mt-6 border-t border-slate-100 bg-white px-5 py-4';

export function LobBaselinesPanel({
  data,
  readOnly,
  activeId,
  onExecute,
  onClose,
  onCompare,
}: {
  data: LobData;
  readOnly: boolean;
  /** Linha de base em comparação no gráfico, se houver. */
  activeId?: string;
  onExecute: (command: LobCommand) => Promise<unknown>;
  onClose: () => void;
  onCompare: (baselineId: string | undefined) => void;
}) {
  const context = usePlanning();
  const confirm = useConfirm();
  const { toast } = useToast();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const users = context.state === 'ready' ? context.planning.data.users : [];
  const author = (id: string) => users.find(u => u.id === id)?.name ?? 'sistema';
  // A referência primeiro; depois da mais nova para a mais antiga.
  const ordered = useMemo(
    () => [...data.baselines].sort((a, b) => Number(!!b.reference) - Number(!!a.reference) || b.createdAt.localeCompare(a.createdAt)),
    [data.baselines],
  );
  const reference = data.baselines.find(b => b.reference);
  // Sem referência marcada (obra sem a 0080 ou sem manual), os indicadores usam a manual mais recente.
  const fallback = reference ? undefined : performanceBaseline(data.baselines);
  const currentFinish = useMemo(() => lobSpan(data.activities, data.calendar)?.finish, [data.activities, data.calendar]);
  const full = data.baselines.length >= LOB_LIMITS.baselines;
  const workId = data.activities[0]?.workId ?? data.locals[0]?.workId ?? data.services[0]?.workId ?? '';

  const send = async (command: LobCommand) => {
    setBusy(true);
    try {
      await onExecute(command);
      return true;
    } catch (error) {
      toast({ title: 'Não foi possível salvar', description: errorMessage(error), tone: 'danger' });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    const trimmed = name.replace(/\s+/g, ' ').trim();
    if (!trimmed || readOnly || full || busy) return;
    if (await send({ type: 'create_baseline', workId, name: trimmed.slice(0, LOB_LIMITS.name) })) {
      toast({ title: `Linha de base "${trimmed}" salva` });
      setName('');
    }
  };

  return (
    <Drawer open onClose={onClose} title="Linhas de base" description="Linha de Balanço · fotos das datas de todos os blocos">
      <p className="mb-3 text-xs text-slate-600">
        A <strong>referência</strong> é a que IDP, Curva S, dashboards, PDF, Claudia e o resumo de sábado usam.
        {reference
          ? ` Hoje: "${reference.name}".`
          : fallback
            ? ` Nenhuma marcada: o sistema usa a manual mais recente, "${fallback.name}".`
            : // 22/12/2026 (regra do usuário): sem linha de base manual não há IDP (a automática só conta como referência).
              ` ${ordered.length ? 'Nenhuma marcada e nenhuma manual' : 'Nenhuma ainda'}: sem linha de base manual não há IDP.${
                readOnly ? '' : ' Salve uma abaixo e torne-a referência (cadeado).'
              }`}{' '}
        Uma linha de base nova entra na lista sem trocar a referência.
      </p>
      <ul className="space-y-3">
        {!ordered.length && (
          <li className="py-6 text-center text-sm text-slate-500">Nenhuma linha de base ainda. Salve a primeira abaixo.</li>
        )}
        {ordered.map(b => {
          const active = b.id === activeId;
          // Último dia trabalhado na foto: o término previsto que ela guardava (o gravado nela; nas
          // linhas de base antigas, o calculado pelo calendário da obra).
          const finish = baselineFinishDate(b, data.calendar);
          // Diferença em DIAS ÚTEIS do calendário da obra (como o desvio de cada bloco e o cartão
          // "Término previsto"): positiva quando o cronograma atual termina depois da foto.
          const delta = finish && currentFinish ? workdayDelta(finish, currentFinish, data.calendar) : undefined;
          return (
            <li key={b.id} className={`rounded-xl border px-3 py-3 ${active ? 'border-primary-ring bg-primary-soft' : 'border-slate-200'}`}>
              <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
                <span className="break-words">{b.name}</span>
                {b.automatic && <span className="badge-muted px-2 py-0 text-[10px]">automática</span>}
                {b.reference && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2 py-0 text-[10px] font-semibold text-primary">
                    <Lock size={10} aria-hidden />
                    Referência dos indicadores
                  </span>
                )}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                {formatTimestamp(b.createdAt)} · {author(b.createdBy)} · {plural(b.snapshot.length, 'bloco', 'blocos')}
              </p>
              <p className="mt-0.5 text-xs text-slate-600">
                {finish ? (
                  <>
                    Término {formatDate(finish)}
                    {delta !== undefined && (
                      <>
                        {' · '}
                        <span className={delta > 0 ? 'font-semibold text-danger' : delta < 0 ? 'font-semibold text-success' : ''}>
                          {delta
                            ? `cronograma atual ${delta > 0 ? '+' : '−'}${plural(Math.abs(delta), 'dia útil', 'dias úteis')}`
                            : 'igual ao atual'}
                        </span>
                      </>
                    )}
                  </>
                ) : (
                  'Sem blocos na foto'
                )}
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="button-ghost px-2.5 py-1.5 text-xs"
                  aria-pressed={active}
                  onClick={() => onCompare(active ? undefined : b.id)}
                >
                  {active ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
                  {active ? 'Comparando' : 'Comparar'}
                </button>
                {!readOnly && (
                  <>
                    <button
                      type="button"
                      className="button-ghost px-2.5 py-1.5 text-xs"
                      aria-label={`Restaurar ${b.name}`}
                      disabled={busy}
                      onClick={async () => {
                        const ok = await confirm({
                          title: `Restaurar "${b.name}"?`,
                          description:
                            'Os blocos voltam às datas e durações desta foto; blocos criados depois dela ficam onde estão. "Desfazer" devolve o estado atual.',
                          confirmLabel: 'Restaurar',
                        });
                        if (ok && (await send({ type: 'restore_baseline', baselineId: b.id }))) {
                          toast({ title: 'Cronograma restaurado', description: `A partir da linha de base "${b.name}".` });
                          onClose();
                        }
                      }}
                    >
                      <RotateCcw size={14} aria-hidden />
                      Restaurar
                    </button>
                    {!b.reference && (
                      <button
                        type="button"
                        className="button-ghost px-2.5 py-1.5 text-xs"
                        aria-label={`Tornar ${b.name} a referência`}
                        disabled={busy}
                        onClick={async () => {
                          const ok = await confirm({
                            title: `Tornar "${b.name}" a referência dos indicadores?`,
                            description: `IDP, Curva S, dashboards, PDF, Claudia e o resumo de sábado passam a comparar com ela${
                              reference ? `, no lugar de "${reference.name}"` : ''
                            }. A troca fica no Histórico.`,
                            confirmLabel: 'Tornar referência',
                          });
                          if (ok && (await send({ type: 'set_reference_baseline', baselineId: b.id })))
                            toast({ title: 'Referência trocada', description: `Os indicadores comparam com "${b.name}".` });
                        }}
                      >
                        <Lock size={14} aria-hidden />
                        Tornar referência
                      </button>
                    )}
                    <button
                      type="button"
                      className="button-ghost px-2.5 py-1.5 text-xs hover:text-danger"
                      aria-label={`Excluir ${b.name}`}
                      title={b.reference ? 'A referência não pode ser excluída. Torne outra a referência antes.' : undefined}
                      disabled={busy || !!b.reference}
                      onClick={async () => {
                        if (await confirm({ title: `Excluir a linha de base "${b.name}"?`, confirmLabel: 'Excluir', tone: 'danger' })) {
                          if (active) onCompare(undefined);
                          send({ type: 'delete_baseline', baselineId: b.id });
                        }
                      }}
                    >
                      <Trash2 size={14} aria-hidden />
                      Excluir
                    </button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {!readOnly && (
        <form
          className={`${drawerFooter} space-y-2`}
          onSubmit={event => {
            event.preventDefault();
            save();
          }}
        >
          <label htmlFor="lob-baseline-name" className="text-sm font-semibold text-slate-700">
            Nova linha de base
          </label>
          <div className="flex gap-2">
            <input
              id="lob-baseline-name"
              className="field"
              placeholder="Ex.: Aprovada pela diretoria"
              maxLength={LOB_LIMITS.name}
              value={name}
              disabled={busy || full || !data.activities.length}
              onChange={event => setName(event.target.value)}
            />
            <button type="submit" className="button shrink-0" disabled={busy || full || !name.trim() || !data.activities.length}>
              Salvar
            </button>
          </div>
          <p className="text-xs text-slate-500">
            {!data.activities.length
              ? 'Sem blocos não há o que guardar.'
              : full
                ? `A obra já tem ${LOB_LIMITS.baselines} linhas de base, o máximo. Exclua alguma para salvar outra.`
                : 'Guarda as datas de todos os blocos de hoje para comparar ou restaurar depois.'}
          </p>
        </form>
      )}
    </Drawer>
  );
}
