'use client';
import { useState } from 'react';
import { CheckCircle2, GitBranch, Pencil, Plus, Trash2 } from 'lucide-react';
import { LOB_SCENARIO_LIMITS, type LobScenarioSummary, type ScenarioComparison } from '@/domain/lob-scenario';
import { useConfirm } from '@/modules/layout/confirm';
import { useToast } from '@/modules/layout/toast';
import { formatDate, formatTimestamp } from '@/shared/format';

/** Seletor "Cronograma" e barra do cenário aberto (16/12/2026, pedido da Giovanna; modelo aprovado, seção 1 e
 * regras 1 a 8). O seletor fica na barra da aba 1.1: "Oficial" ou um dos cenários da obra. Dentro de um cenário, a
 * barra diz de quem é e quando foi copiado, liga "Comparar com o oficial" (contorno tracejado onde o bloco está no
 * oficial), mostra o término do cenário contra o do oficial e oferece Renomear, Adotar como oficial e Excluir.
 * Cenário adotado fica na lista só para leitura. */

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const errorMessage = (error: unknown) => (error instanceof Error && error.message ? error.message : 'Falha na comunicação com o servidor.');
const workdays = (n: number) => plural(Math.abs(n), 'dia útil', 'dias úteis');

export function LobScenarioBar({
  scenarios,
  activeId,
  onSelect,
  canEdit,
  actorId,
  isAdmin,
  comparison,
  localName,
  compare,
  onCompareChange,
  onCreate,
  onRename,
  onDelete,
  onAdopt,
  busy,
}: {
  scenarios: LobScenarioSummary[];
  /** Cenário aberto; ausente = oficial. */
  activeId?: string;
  onSelect: (id: string | undefined) => void;
  /** Quem pode alterar a Linha de Balanço (regra 3): cria, renomeia, adota e exclui. */
  canEdit: boolean;
  actorId?: string;
  isAdmin: boolean;
  comparison?: ScenarioComparison;
  /** Nome do local de um marco (`null` = obra inteira). */
  localName?: (localId: string | null) => string;
  compare: boolean;
  onCompareChange: (on: boolean) => void;
  onCreate: (name: string) => Promise<void>;
  onRename: (id: string, name: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onAdopt: (id: string) => Promise<void>;
  busy?: boolean;
}) {
  const confirm = useConfirm();
  const { toast } = useToast();
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState('');
  const [working, setWorking] = useState(false);
  const open = scenarios.filter(s => !s.adoptedAt);
  const adopted = scenarios.filter(s => s.adoptedAt);
  const active = scenarios.find(s => s.id === activeId);
  const full = open.length >= LOB_SCENARIO_LIMITS.open;
  const disabled = busy || working;

  const run = async (task: () => Promise<void>) => {
    setWorking(true);
    try {
      await task();
      return true;
    } catch (error) {
      toast({ title: 'Não foi possível salvar', description: errorMessage(error), tone: 'danger' });
      return false;
    } finally {
      setWorking(false);
    }
  };
  const submitName = async () => {
    const trimmed = name.replace(/\s+/g, ' ').trim();
    if (!trimmed) return;
    if (creating && (await run(() => onCreate(trimmed)))) {
      setCreating(false);
      setName('');
    }
    if (renaming && active && (await run(() => onRename(active.id, trimmed)))) {
      setRenaming(false);
      setName('');
    }
  };
  const adopt = async () => {
    if (!active) return;
    const c = comparison;
    const changes = active.officialChanges ?? 0;
    const ok = await confirm({
      title: `Adotar "${active.name}" como oficial?`,
      description: (
        <span className="space-y-2">
          <span className="block">
            {c
              ? `${plural(c.changed, 'bloco muda', 'blocos mudam')} de data, ${plural(c.added, 'entra', 'entram')} e ${plural(c.removed, 'sai', 'saem')}.`
              : 'As datas, as ligações e os blocos do cenário vão para o oficial.'}{' '}
            Bloco já medido nunca é excluído.
          </span>
          {changes > 0 && (
            <span className="block font-semibold text-warning">
              O oficial teve {plural(changes, 'alteração', 'alterações')} desde a cópia ({formatTimestamp(active.createdAt)}). Nos blocos
              que o cenário mexeu, ficam as datas do cenário; o que o oficial ganhou depois da cópia fica.
            </span>
          )}
          <span className="block">
            Antes, o sistema guarda a linha de base automática “Antes de adotar o cenário {active.name}”. Tudo numa gravação só, que entra
            no Histórico e no Desfazer do oficial. A linha de base de referência não muda.
          </span>
        </span>
      ),
      confirmLabel: 'Adotar',
    });
    if (ok) await run(() => onAdopt(active.id));
  };
  const remove = async () => {
    if (!active) return;
    const ok = await confirm({
      title: `Excluir o cenário "${active.name}"?`,
      description: 'O oficial não muda. O cenário some para todos.',
      confirmLabel: 'Excluir',
      tone: 'danger',
    });
    if (ok && (await run(() => onDelete(active.id)))) onSelect(undefined);
  };
  const canDelete = !!active && canEdit && (active.createdBy === actorId || isAdmin);
  // Regra 5: os marcos que o cenário mexeu (data diferente, novos ou excluídos), na ordem das datas.
  const movedMilestones = (comparison?.milestones ?? []).filter(
    m => m.official === undefined || m.scenario === undefined || (m.deltaDays !== undefined && m.deltaDays !== 0),
  );

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="lob-scenario" className="flex items-center gap-1.5 text-sm font-semibold text-slate-700">
          <GitBranch size={15} aria-hidden /> Cronograma
        </label>
        <select
          id="lob-scenario"
          className="field w-auto min-w-[10rem] py-1.5 text-sm"
          value={activeId ?? ''}
          disabled={disabled}
          onChange={event => {
            setCreating(false);
            setRenaming(false);
            onSelect(event.target.value || undefined);
          }}
        >
          <option value="">Oficial</option>
          {open.length > 0 && (
            <optgroup label="Cenários">
              {open.map(s => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </optgroup>
          )}
          {adopted.length > 0 && (
            <optgroup label="Adotados (só leitura)">
              {adopted.map(s => (
                <option key={s.id} value={s.id}>
                  {s.name} · adotado em {formatDate(s.adoptedAt!.slice(0, 10))}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        {canEdit && !creating && (
          <button
            type="button"
            className="button-ghost px-2.5 py-1.5 text-xs"
            disabled={disabled || full}
            title={full ? `A obra já tem ${LOB_SCENARIO_LIMITS.open} cenários abertos. Exclua um para criar outro.` : undefined}
            onClick={() => {
              setRenaming(false);
              setCreating(true);
              setName(`Cenário ${open.length + 1}`);
            }}
          >
            <Plus size={14} aria-hidden /> Novo cenário
          </button>
        )}
        {(creating || renaming) && (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={event => {
              event.preventDefault();
              submitName();
            }}
          >
            <label htmlFor="lob-scenario-name" className="sr-only">
              Nome do cenário
            </label>
            <input
              id="lob-scenario-name"
              className="field w-56 py-1.5 text-sm"
              maxLength={LOB_SCENARIO_LIMITS.name}
              value={name}
              autoFocus
              disabled={disabled}
              onChange={event => setName(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Escape') {
                  setCreating(false);
                  setRenaming(false);
                }
              }}
            />
            <button type="submit" className="button px-3 py-1.5 text-xs" disabled={disabled || !name.trim()}>
              {creating ? 'Criar cópia do oficial' : 'Renomear'}
            </button>
            <button
              type="button"
              className="button-ghost px-2.5 py-1.5 text-xs"
              onClick={() => {
                setCreating(false);
                setRenaming(false);
              }}
            >
              Cancelar
            </button>
          </form>
        )}
      </div>
      {active && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-primary-ring bg-primary-soft px-3 py-2 text-sm"
        >
          <p className="min-w-0 text-slate-800">
            <span className="font-semibold">
              {active.adoptedAt ? 'Cenário adotado' : 'Cenário'} “{active.name}”
            </span>
            <span className="text-slate-600">
              {' '}
              · cópia de {formatTimestamp(active.createdAt)}
              {active.createdByName ? ` por ${active.createdByName}` : ''}
              {active.adoptedAt &&
                ` · adotado em ${formatTimestamp(active.adoptedAt)}${active.adoptedByName ? ` por ${active.adoptedByName}` : ''}`}
            </span>
            {comparison?.scenarioFinish && (
              <span className="block text-xs text-slate-600">
                Término do cenário {formatDate(comparison.scenarioFinish)}
                {comparison.officialFinish && ` · oficial ${formatDate(comparison.officialFinish)}`}
                {comparison.finishDeltaDays !== undefined && (
                  <span
                    className={
                      comparison.finishDeltaDays < 0
                        ? 'font-semibold text-success'
                        : comparison.finishDeltaDays > 0
                          ? 'font-semibold text-danger'
                          : ''
                    }
                  >
                    {' · '}
                    {comparison.finishDeltaDays
                      ? `${workdays(comparison.finishDeltaDays)} ${comparison.finishDeltaDays < 0 ? 'antes' : 'depois'}`
                      : 'mesmo término'}
                  </span>
                )}
                {' · '}
                {plural(comparison.changed, 'bloco mudado', 'blocos mudados')}
                {comparison.added ? `, ${plural(comparison.added, 'novo', 'novos')}` : ''}
                {comparison.removed ? `, ${plural(comparison.removed, 'excluído', 'excluídos')}` : ''}
              </span>
            )}
            {movedMilestones.length > 0 && (
              <span className="block text-xs text-slate-600">
                Marcos:{' '}
                {movedMilestones.slice(0, 5).map((m, index) => (
                  <span key={m.activityId}>
                    {index > 0 && ' · '}
                    {m.name}
                    {localName ? ` (${localName(m.localId)})` : ''}{' '}
                    {m.scenario === undefined ? (
                      <span className="font-semibold text-danger">excluído no cenário</span>
                    ) : m.official === undefined ? (
                      <span className="font-semibold">novo, {formatDate(m.scenario)}</span>
                    ) : (
                      <span className={m.deltaDays! < 0 ? 'font-semibold text-success' : 'font-semibold text-danger'}>
                        {formatDate(m.scenario)} ({m.deltaDays! > 0 ? '+' : '−'}
                        {Math.abs(m.deltaDays!)} d.u.)
                      </span>
                    )}
                  </span>
                ))}
                {movedMilestones.length > 5 && ` · e mais ${movedMilestones.length - 5}`}
              </span>
            )}
            <span className="block text-xs text-slate-500">
              Indicadores, dashboards, Claudia e FVS seguem o oficial. Medição, custos, locais e linhas de base, só no oficial.
            </span>
          </p>
          <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <input type="checkbox" checked={compare} onChange={event => onCompareChange(event.target.checked)} />
            Comparar com o oficial
          </label>
          {canEdit && !active.adoptedAt && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="button-ghost px-2.5 py-1.5 text-xs"
                disabled={disabled}
                onClick={() => {
                  setCreating(false);
                  setRenaming(true);
                  setName(active.name);
                }}
              >
                <Pencil size={14} aria-hidden /> Renomear
              </button>
              <button type="button" className="button px-3 py-1.5 text-xs" disabled={disabled} onClick={adopt}>
                <CheckCircle2 size={14} aria-hidden /> Adotar como oficial
              </button>
            </div>
          )}
          {canDelete && (
            <button type="button" className="button-ghost px-2.5 py-1.5 text-xs hover:text-danger" disabled={disabled} onClick={remove}>
              <Trash2 size={14} aria-hidden /> Excluir cenário
            </button>
          )}
        </div>
      )}
    </div>
  );
}
