'use client';
import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Check, ChevronDown, GitCompare, Pencil, Plus, RefreshCw, Workflow, X } from 'lucide-react';
import {
  MAPPING_SOURCE_LABELS,
  SUPPLY_LIMITS,
  type MappingSource,
  type ResolvedService,
  type ServiceStandardsCommand,
  type StandardActivity,
  type SupplyWorkResponse,
} from '@/domain/supply';
import { errorText, fetchSupplyWork, saveServiceStandards, saveStandardActivity } from '@/modules/suprimentos/api';
import { Chip } from '@/modules/pendencias/parts';
import { useConfirm } from '@/modules/layout/confirm';
import { HelpNote } from '@/modules/layout/help-note';
import { useToast } from '@/modules/layout/toast';
import { Callout } from '@/modules/planejamento/ui';
import {
  COMPARE_FILTERS,
  EMPTY_ACTIVITY_FORM,
  NO_LINK_VALUE,
  OUTSIDE_VALUE,
  activitiesByStage,
  activityFormOf,
  activityLabel,
  blocksLabel,
  compareCounts,
  compareWorks,
  dateRangeText,
  filterServices,
  isUnmapped,
  linkForSelection,
  moveActivityPlan,
  newActivityOrderIndex,
  offersNoLink,
  parseActivityForm,
  scheduleWorkOf,
  serviceSelectValue,
  statusSummary,
  suggestionLinks,
  type ActivityForm,
  type CompareKind,
  type StageGroup,
} from './standard-activities-model';
import {
  CatalogNotice,
  SectionSkeleton,
  WorkBadge,
  putScheduleWork,
  reloadSupplyCatalog,
  scheduleWorksOf,
  useScheduleWorks,
  useSupplyCatalog,
  type SupplyCatalogData,
} from './supply-settings';

/** Configurações › Macrofluxo padrão (cronograma de suprimentos, 15/12/2026, Tela 4 do modelo aprovado "Cronograma de
 * suprimentos", regras 2 a 4 e D7 de `src/domain/supply.ts`):
 *  (a) as atividades padrão da ATR, por etapa da obra: sigla, nome, etapa, ordem (subir e descer dentro da etapa) e
 *      ativa; "Nova atividade". Só leitura sem `canEdit` (módulo Suprimentos).
 *  (b) De-para por obra: cada serviço da Linha de Balanço da obra aponta para uma atividade padrão, fica "fora do
 *      padrão" ou sem ligação. A sugestão pelo nome vem pré-escolhida, mas só vale depois de confirmada (um a um ou
 *      "Confirmar as N sugestões"). Edita quem tem `canEditWork` (módulo Suprimentos, ou Longo prazo sem ser só
 *      leitura). A obra só entra no cronograma quando tem pelo menos um serviço ligado (D7).
 *  (c) Comparar obras: uma linha por atividade padrão e uma coluna por obra do cronograma, com os serviços ligados e a
 *      situação (par direto ou só numa obra). Lê as obras só quando a parte é aberta.
 * O catálogo vem de `useSupplyCatalog` (o mesmo de Configurações › Suprimentos); a rota decide quem vê (403 → nada). */

const CELL = '[&_tbody_td]:px-2.5 [&_tbody_th]:px-2.5 [&_thead_th]:px-2.5';

// ─── (a) Atividades padrão ──────────────────────────────────────────────────────────

function ActivityFields({
  form,
  setForm,
  stages,
  busy,
  idPrefix,
}: {
  form: ActivityForm;
  setForm: (form: ActivityForm) => void;
  stages: string[];
  busy: boolean;
  idPrefix: string;
}) {
  const listId = `${idPrefix}-etapas`;
  return (
    <>
      <label className="block text-xs font-semibold text-slate-600">
        <span className="mb-1 block">Sigla</span>
        <input
          className="field w-24 py-1.5 text-sm uppercase"
          maxLength={SUPPLY_LIMITS.code}
          placeholder="EST"
          value={form.code}
          disabled={busy}
          onChange={e => setForm({ ...form, code: e.target.value })}
        />
      </label>
      <label className="block min-w-0 flex-1 basis-56 text-xs font-semibold text-slate-600">
        <span className="mb-1 block">Nome</span>
        <input
          className="field py-1.5 text-sm"
          required
          maxLength={SUPPLY_LIMITS.name}
          placeholder="Estrutura de concreto"
          value={form.name}
          disabled={busy}
          onChange={e => setForm({ ...form, name: e.target.value })}
        />
      </label>
      <label className="block min-w-0 basis-48 text-xs font-semibold text-slate-600">
        <span className="mb-1 block">Etapa da obra</span>
        <input
          className="field py-1.5 text-sm"
          required
          list={listId}
          maxLength={SUPPLY_LIMITS.stage}
          placeholder="Superestrutura"
          value={form.stage}
          disabled={busy}
          onChange={e => setForm({ ...form, stage: e.target.value })}
        />
        <datalist id={listId}>
          {stages.map(stage => (
            <option key={stage} value={stage} />
          ))}
        </datalist>
      </label>
      <label className="flex items-center gap-2 pb-2 text-sm text-slate-700">
        <input type="checkbox" checked={form.active} disabled={busy} onChange={e => setForm({ ...form, active: e.target.checked })} />
        Ativa
      </label>
    </>
  );
}

function NewActivityForm({ activities, stages, onClose }: { activities: StandardActivity[]; stages: string[]; onClose: () => void }) {
  const { toast } = useToast();
  const [form, setForm] = useState<ActivityForm>(EMPTY_ACTIVITY_FORM);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const idPrefix = useId();
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const parsed = parseActivityForm(form, activities);
    if (!parsed.ok) {
      setError(parsed.message);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await saveStandardActivity({ ...parsed.input, orderIndex: newActivityOrderIndex(activities, parsed.input.stage) });
      await reloadSupplyCatalog(true);
      toast({ title: `Atividade "${parsed.input.name}" cadastrada.`, tone: 'success' });
      onClose();
    } catch (cause) {
      setError(errorText(cause, 'Não foi possível cadastrar a atividade.'));
      setBusy(false);
    }
  };
  return (
    <form
      aria-label="Nova atividade padrão"
      className="mt-4 rounded-xl border border-primary-ring bg-primary-soft/40 p-4"
      onSubmit={submit}
    >
      <div className="flex flex-wrap items-end gap-3">
        <ActivityFields form={form} setForm={setForm} stages={stages} busy={busy} idPrefix={idPrefix} />
        <div className="ml-auto flex gap-2 pb-0.5">
          <button type="button" className="button-ghost" disabled={busy} onClick={onClose}>
            <X size={15} aria-hidden />
            Cancelar
          </button>
          <button type="submit" className="button" disabled={busy}>
            <Check size={15} aria-hidden />
            {busy ? 'Gravando…' : 'Cadastrar'}
          </button>
        </div>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        Entra no fim da etapa escolhida; etapa nova vai para o fim do macrofluxo. A ordem se ajusta depois com as setas.
      </p>
      {error && (
        <p className="mt-2 text-sm font-medium text-danger" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function EditActivityRow({
  activity,
  activities,
  stages,
  onClose,
}: {
  activity: StandardActivity;
  activities: StandardActivity[];
  stages: string[];
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [form, setForm] = useState<ActivityForm>(() => activityFormOf(activity));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const idPrefix = useId();
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const parsed = parseActivityForm(form, activities, activity.id);
    if (!parsed.ok) {
      setError(parsed.message);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await saveStandardActivity({ id: activity.id, ...parsed.input, orderIndex: activity.orderIndex });
      await reloadSupplyCatalog(true);
      toast({ title: `Atividade "${parsed.input.name}" alterada.`, tone: 'success' });
      onClose();
    } catch (cause) {
      setError(errorText(cause, 'Não foi possível gravar a atividade.'));
      setBusy(false);
    }
  };
  // A edição ocupa a linha inteira numa célula só, com o formulário dentro dela.
  return (
    <tr className="bg-primary-soft/40">
      <td colSpan={6}>
        <form onSubmit={submit} aria-label={`Editar ${activity.name}`} className="flex flex-wrap items-end gap-3">
          <ActivityFields form={form} setForm={setForm} stages={stages} busy={busy} idPrefix={idPrefix} />
          <div className="ml-auto flex gap-1 pb-0.5">
            <button type="submit" className="button px-3 py-1.5 text-xs" disabled={busy}>
              <Check size={14} aria-hidden />
              {busy ? 'Gravando…' : 'Salvar'}
            </button>
            <button type="button" className="button-ghost px-3 py-1.5 text-xs" disabled={busy} onClick={onClose}>
              <X size={14} aria-hidden />
              Cancelar
            </button>
          </div>
        </form>
        {error && (
          <p className="mt-2 text-xs font-medium text-danger" role="alert">
            {error}
          </p>
        )}
      </td>
    </tr>
  );
}

function ActivitiesPanel({ data }: { data: SupplyCatalogData }) {
  const { toast } = useToast();
  const confirm = useConfirm();
  const { catalog, canEdit } = data;
  const groups = useMemo(() => activitiesByStage(catalog.activities), [catalog.activities]);
  const stages = groups.map(g => g.stage);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string>();
  /** Uma gravação por vez (subir, descer, ativar): o resto fica travado até a releitura. */
  const [busyId, setBusyId] = useState<string>();
  const active = catalog.activities.filter(a => a.active).length;

  const write = async (updates: { activity: StandardActivity; orderIndex?: number; active?: boolean }[]) => {
    for (const u of updates)
      await saveStandardActivity({
        id: u.activity.id,
        code: u.activity.code,
        name: u.activity.name,
        stage: u.activity.stage,
        active: u.active ?? u.activity.active,
        orderIndex: u.orderIndex ?? u.activity.orderIndex,
      });
    await reloadSupplyCatalog(true);
  };
  const move = async (activity: StandardActivity, direction: -1 | 1) => {
    if (busyId) return;
    const plan = moveActivityPlan(catalog.activities, activity.id, direction);
    if (!plan.length) return;
    const byId = new Map(catalog.activities.map(a => [a.id, a]));
    setBusyId(activity.id);
    try {
      await write(
        plan.flatMap(p => {
          const current = byId.get(p.id);
          return current ? [{ activity: current, orderIndex: p.orderIndex }] : [];
        }),
      );
    } catch (cause) {
      toast({
        title: 'Não foi possível mudar a ordem.',
        description: errorText(cause, 'Falha na comunicação com o servidor.'),
        tone: 'danger',
      });
      await reloadSupplyCatalog(true);
    } finally {
      setBusyId(undefined);
    }
  };
  const toggle = async (activity: StandardActivity) => {
    if (busyId) return;
    if (
      activity.active &&
      !(await confirm({
        title: `Desativar "${activity.name}"?`,
        description:
          'A atividade sai do macrofluxo: os serviços ligados a ela deixam de contar no cronograma de suprimentos (voltam a sugestão) e ela some do aviso da Linha de Balanço. As ligações ficam guardadas e voltam se ela for ativada de novo.',
        confirmLabel: 'Desativar',
        tone: 'danger',
      }))
    )
      return;
    setBusyId(activity.id);
    try {
      await write([{ activity, active: !activity.active }]);
      toast({ title: activity.active ? `"${activity.name}" desativada.` : `"${activity.name}" ativada.`, tone: 'success' });
    } catch (cause) {
      toast({
        title: 'Não foi possível alterar a atividade.',
        description: errorText(cause, 'Falha na comunicação com o servidor.'),
        tone: 'danger',
      });
    } finally {
      setBusyId(undefined);
    }
  };

  const row = (group: StageGroup, activity: StandardActivity, index: number) => {
    if (editing === activity.id)
      return (
        <EditActivityRow
          key={activity.id}
          activity={activity}
          activities={catalog.activities}
          stages={stages}
          onClose={() => setEditing(undefined)}
        />
      );
    const locked = Boolean(busyId) || editing !== undefined;
    return (
      <tr key={activity.id} className={activity.active ? undefined : 'text-slate-500'}>
        <td className="whitespace-nowrap font-bold text-primary-ink">{activity.code || '—'}</td>
        <th scope="row" className={activity.active ? undefined : 'font-medium text-slate-500'}>
          {activity.name}
        </th>
        <td className="text-xs">{activity.stage}</td>
        <td className="whitespace-nowrap">
          {canEdit ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                className="button-ghost px-1.5 py-1"
                aria-label={`Subir ${activity.name}`}
                disabled={locked || index === 0}
                onClick={() => move(activity, -1)}
              >
                <ArrowUp size={14} aria-hidden />
              </button>
              <button
                type="button"
                className="button-ghost px-1.5 py-1"
                aria-label={`Descer ${activity.name}`}
                disabled={locked || index === group.activities.length - 1}
                onClick={() => move(activity, 1)}
              >
                <ArrowDown size={14} aria-hidden />
              </button>
              <span className="ml-1 text-[11px] tabular-nums text-slate-500">{activity.orderIndex}</span>
            </div>
          ) : (
            <span className="text-xs tabular-nums">{activity.orderIndex}</span>
          )}
        </td>
        <td>
          {canEdit ? (
            <div className="flex items-center">
              <button
                type="button"
                role="switch"
                aria-checked={activity.active}
                aria-label={`${activity.name}: ${activity.active ? 'ativa' : 'inativa'}`}
                disabled={locked}
                onClick={() => toggle(activity)}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition disabled:opacity-60 ${
                  activity.active ? 'bg-primary' : 'bg-slate-300'
                }`}
              >
                <span
                  aria-hidden
                  className={`inline-block h-4 w-4 rounded-full bg-white shadow transition ${activity.active ? 'translate-x-4' : 'translate-x-0.5'}`}
                />
              </button>
              <span className="ml-2 text-xs">{activity.active ? 'Ativa' : 'Inativa'}</span>
            </div>
          ) : (
            <span className="text-xs">{activity.active ? 'Ativa' : 'Inativa'}</span>
          )}
        </td>
        <td className="text-right">
          {canEdit && (
            <button
              type="button"
              className="button-ghost px-3 py-1.5 text-xs"
              disabled={locked}
              onClick={() => setEditing(activity.id)}
              aria-label={`Editar ${activity.name}`}
            >
              <Pencil size={14} aria-hidden />
              Editar
            </button>
          )}
        </td>
      </tr>
    );
  };

  return (
    <div className="panel relative p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="macrofluxo-atividades" className="text-sm font-bold text-slate-800">
          Atividades padrão
          <span className="ml-2 text-xs font-normal text-slate-500">
            {catalog.activities.length} atividades, {active} ativas
          </span>
        </h3>
        {canEdit && (
          <button type="button" className="button" disabled={adding} onClick={() => setAdding(true)}>
            <Plus size={15} aria-hidden />
            Nova atividade
          </button>
        )}
      </div>
      <p className="mt-1 max-w-4xl text-sm text-slate-500">
        O cadastro único das atividades da ATR, na ordem da obra. Cada serviço da Linha de Balanço aponta para uma delas no de-para abaixo,
        e cada uma leva os seus insumos (Suprimentos › Insumos por atividade).
      </p>
      {!canEdit && <p className="mt-2 text-xs text-slate-500">Só leitura: edita quem tem o módulo Suprimentos.</p>}
      {adding && <NewActivityForm activities={catalog.activities} stages={stages} onClose={() => setAdding(false)} />}
      {groups.length === 0 ? (
        <p className="mt-4 text-sm text-slate-700">Nenhuma atividade padrão cadastrada.</p>
      ) : (
        <div
          className="relative mt-4 max-h-[640px] overflow-auto custom-scrollbar"
          role="region"
          aria-labelledby="macrofluxo-atividades"
          tabIndex={0}
        >
          <table className={`data-table min-w-[720px] ${CELL}`}>
            <thead>
              <tr>
                <th scope="col">Sigla</th>
                <th scope="col">Nome</th>
                <th scope="col">Etapa</th>
                <th scope="col">Ordem</th>
                <th scope="col">Ativa</th>
                <th scope="col">
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
            </thead>
            {groups.map(group => (
              <tbody key={group.stage}>
                <tr className="bg-slate-50">
                  <th scope="rowgroup" colSpan={6} className="text-xs font-bold text-slate-600">
                    {group.stage} · {group.activities.length}
                  </th>
                </tr>
                {group.activities.map((activity, index) => row(group, activity, index))}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </div>
  );
}

// ─── (b) De-para por obra ───────────────────────────────────────────────────────────

const SOURCE_TONE: Record<MappingSource, string> = {
  manual: 'bg-success-soft text-emerald-800 ring-success-ring',
  fluxo: 'bg-primary-soft text-primary-ink ring-primary-ring',
  sugestao: 'bg-warning-soft text-amber-800 ring-warning-ring',
  nenhuma: 'bg-slate-100 text-slate-600 ring-slate-200',
};

type WorkState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'unavailable'; message: string }
  | { status: 'ready'; body: Extract<SupplyWorkResponse, { available: true }> };

function ActivityOptions({ groups }: { groups: StageGroup[] }) {
  return (
    <>
      {groups.map(group => (
        <optgroup key={group.stage} label={group.stage}>
          {group.activities.map(a => (
            <option key={a.id} value={a.id}>
              {activityLabel(a)}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
}

function ServiceRow({
  service,
  groups,
  activityName,
  canEdit,
  busy,
  onSave,
}: {
  service: ResolvedService;
  groups: StageGroup[];
  activityName: (id: string) => string;
  canEdit: boolean;
  busy: boolean;
  onSave: (links: ServiceStandardsCommand['links'], message: string) => void;
}) {
  const value = serviceSelectValue(service);
  const suggestion = service.source === 'sugestao';
  const range = dateRangeText(service.firstStart, service.lastFinish);
  const current = service.outside ? 'Fora do padrão' : service.activityId ? activityName(service.activityId) : '—';
  return (
    <tr>
      <th scope="row" className="min-w-56">
        {service.name}
      </th>
      <td className="whitespace-nowrap text-xs">
        {service.blocks ? (
          <>
            <span className="font-semibold text-slate-700">{blocksLabel(service.blocks)}</span>
            {range && <span className="block text-slate-500">{range}</span>}
          </>
        ) : (
          <span className="font-semibold text-amber-800">sem bloco</span>
        )}
      </td>
      <td className="min-w-72">
        {canEdit ? (
          <select
            className={`field py-1.5 text-sm ${suggestion ? 'border-dashed border-warning-ring bg-warning-soft/60 italic' : ''}`}
            aria-label={`Atividade padrão de ${service.name}${suggestion ? ' (sugestão, a confirmar)' : ''}`}
            value={value}
            disabled={busy}
            onChange={e => {
              const next = e.target.value;
              const label = next === OUTSIDE_VALUE ? 'fora do padrão' : next === NO_LINK_VALUE ? 'sem ligação' : activityName(next);
              onSave([linkForSelection(service.name, next)], `${service.name}: ${label}.`);
            }}
          >
            {offersNoLink(service) && <option value={NO_LINK_VALUE}>— sem ligação</option>}
            <ActivityOptions groups={groups} />
            <option value={OUTSIDE_VALUE}>Fora do padrão</option>
          </select>
        ) : (
          <span className="text-sm">
            {current}
            {suggestion && service.suggestionId && (
              <span className="block text-xs italic text-amber-800">sugestão: {activityName(service.suggestionId)}</span>
            )}
          </span>
        )}
      </td>
      <td className="whitespace-nowrap">
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip tone={SOURCE_TONE[service.source]}>
            {service.outside ? `${MAPPING_SOURCE_LABELS.manual} · fora do padrão` : MAPPING_SOURCE_LABELS[service.source]}
          </Chip>
          {canEdit && suggestion && service.suggestionId && (
            <button
              type="button"
              className="button-secondary px-2.5 py-1 text-xs"
              disabled={busy}
              aria-label={`Confirmar a sugestão de ${service.name}: ${activityName(service.suggestionId)}`}
              onClick={() =>
                onSave(
                  [{ serviceName: service.name, activityId: service.suggestionId as string }],
                  `${service.name}: ${activityName(service.suggestionId as string)}.`,
                )
              }
            >
              <Check size={13} aria-hidden />
              Confirmar
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}

function DeParaPanel({ data }: { data: SupplyCatalogData }) {
  const { toast } = useToast();
  const works = useMemo(() => [...data.works].sort((a, b) => a.code.localeCompare(b.code, 'pt-BR')), [data.works]);
  const [workId, setWorkId] = useState('');
  const [state, setState] = useState<WorkState>({ status: 'idle' });
  const [onlyUnmapped, setOnlyUnmapped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!workId) return;
    let alive = true;
    fetchSupplyWork(workId)
      .then(body => {
        if (!alive) return;
        setState(body.available ? { status: 'ready', body } : { status: 'unavailable', message: body.message });
      })
      .catch((cause: unknown) => {
        if (alive) setState({ status: 'error', message: errorText(cause, 'Não foi possível ler a obra.') });
      });
    return () => {
      alive = false;
    };
  }, [workId]);

  const reload = async () => {
    const body = await fetchSupplyWork(workId);
    setState(body.available ? { status: 'ready', body } : { status: 'unavailable', message: body.message });
    if (body.available) putScheduleWork(scheduleWorkOf(body));
  };
  const save = async (links: ServiceStandardsCommand['links'], message: string) => {
    if (busy || !links.length) return;
    setBusy(true);
    setError('');
    try {
      await saveServiceStandards({ workId, links });
    } catch (cause) {
      setError(errorText(cause, 'Não foi possível gravar o de-para.'));
      setBusy(false);
      return;
    }
    toast({ title: message, tone: 'success' });
    try {
      await reload();
    } catch (cause) {
      setError(`Gravado, mas a tela não conseguiu reler a obra. ${errorText(cause, 'Use "Ler de novo".')}`);
    } finally {
      setBusy(false);
    }
  };

  // As atividades da lista vêm da leitura da obra (o catálogo dela), senão do catálogo geral.
  const activities = state.status === 'ready' ? state.body.catalog.activities : data.catalog.activities;
  const groups = useMemo(() => activitiesByStage(activities, { activeOnly: true }), [activities]);
  const names = useMemo(() => new Map(activities.map(a => [a.id, activityLabel(a)])), [activities]);
  const activityName = (id: string) => names.get(id) ?? 'atividade removida';

  return (
    <div data-tour="config-de-para" className="panel relative p-5">
      <h3 className="text-sm font-bold text-slate-800">De-para por obra</h3>
      <p className="mt-1 max-w-4xl text-sm text-slate-500">
        Cada serviço da Linha de Balanço aponta para uma atividade padrão ou fica fora do padrão; vários serviços podem apontar para a
        mesma. A sugestão pelo nome vem marcada e só vale depois de confirmada. A ligação fica no nome do serviço e sobrevive à reimportação
        do Prevision.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="block text-xs font-semibold text-slate-600">
          <span className="mb-1 block">Obra</span>
          <select
            className="field w-72 max-w-full"
            value={workId}
            onChange={e => {
              setWorkId(e.target.value);
              setOnlyUnmapped(false);
              setError('');
              setState(e.target.value ? { status: 'loading' } : { status: 'idle' });
            }}
          >
            <option value="">Escolha a obra…</option>
            {works.map(w => (
              <option key={w.workId} value={w.workId}>
                {w.code} · {w.name}
              </option>
            ))}
          </select>
        </label>
        {state.status === 'ready' && (
          <button
            type="button"
            className="button-ghost"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await reload();
              } catch (cause) {
                setError(errorText(cause, 'Não foi possível ler a obra.'));
              } finally {
                setBusy(false);
              }
            }}
          >
            <RefreshCw size={15} aria-hidden className={busy ? 'animate-spin' : ''} />
            Ler de novo
          </button>
        )}
      </div>
      {works.length === 0 && <p className="mt-3 text-sm text-slate-600">Nenhuma obra ativa liberada para você.</p>}
      {state.status === 'loading' && (
        <div className="mt-4 space-y-2" role="status" aria-label="Lendo a obra">
          <div className="skeleton h-4 w-1/3" aria-hidden />
          <div className="skeleton h-4 w-1/2" aria-hidden />
        </div>
      )}
      {state.status === 'error' && (
        <div className="mt-4">
          <Callout tone="danger" role="alert">
            {state.message}
          </Callout>
        </div>
      )}
      {state.status === 'unavailable' && (
        <div className="mt-4">
          <Callout tone="warning">{state.message}</Callout>
        </div>
      )}
      {state.status === 'ready' && (
        <DeParaTable
          body={state.body}
          groups={groups}
          activityName={activityName}
          busy={busy}
          onSave={save}
          onlyUnmapped={onlyUnmapped}
          setOnlyUnmapped={setOnlyUnmapped}
        />
      )}
      {error && (
        <p className="mt-3 text-sm font-medium text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function DeParaTable({
  body,
  groups,
  activityName,
  busy,
  onSave,
  onlyUnmapped,
  setOnlyUnmapped,
}: {
  body: Extract<SupplyWorkResponse, { available: true }>;
  groups: StageGroup[];
  activityName: (id: string) => string;
  busy: boolean;
  onSave: (links: ServiceStandardsCommand['links'], message: string) => void;
  onlyUnmapped: boolean;
  setOnlyUnmapped: (value: boolean) => void;
}) {
  const { work, services, canEditWork } = body;
  const summary = statusSummary(work.status);
  const suggestions = suggestionLinks(services);
  const unmapped = services.filter(isUnmapped).length;
  const shown = filterServices(services, onlyUnmapped);
  return (
    <div className="mt-4 space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-700">
        <WorkBadge code={work.code} name={work.name} />
        <span className="font-semibold">{work.name}</span>
        <span>
          {work.status.totalServices} {work.status.totalServices === 1 ? 'serviço' : 'serviços'} · {summary.text}
        </span>
        {summary.outOfSchedule && (
          <span className="rounded-full border border-warning-ring bg-warning-soft px-2 py-0.5 text-xs font-semibold text-amber-800">
            fora do cronograma até ter um serviço ligado
          </span>
        )}
      </div>
      {!work.lobAvailable && <Callout tone="warning">Esta obra ainda não tem Linha de Balanço: sem serviço, não há o que ligar.</Callout>}
      {work.lobAvailable && work.status.calendarMissing && (
        <p className="text-xs text-slate-500">Sem calendário cadastrado: a conta da obra usa segunda a sexta, sem feriados.</p>
      )}
      {!canEditWork && <p className="text-xs text-slate-500">Só leitura: edita quem tem o módulo Suprimentos ou o Longo prazo da obra.</p>}
      {services.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={onlyUnmapped} onChange={e => setOnlyUnmapped(e.target.checked)} />
            Só os sem ligação ({unmapped})
          </label>
          {canEditWork && suggestions.length > 0 && (
            <button
              type="button"
              className="button-secondary ml-auto"
              disabled={busy}
              onClick={() =>
                onSave(suggestions, suggestions.length === 1 ? '1 sugestão confirmada.' : `${suggestions.length} sugestões confirmadas.`)
              }
            >
              <Check size={15} aria-hidden />
              {suggestions.length === 1 ? 'Confirmar a sugestão' : `Confirmar as ${suggestions.length} sugestões`}
            </button>
          )}
        </div>
      )}
      {services.length === 0 ? (
        work.lobAvailable && <p className="text-sm text-slate-600">A Linha de Balanço desta obra não tem serviço.</p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-slate-600">Todos os serviços estão ligados ou fora do padrão.</p>
      ) : (
        <div
          className="relative overflow-x-auto custom-scrollbar"
          role="region"
          aria-label={`De-para dos serviços de ${work.name}`}
          tabIndex={0}
        >
          <table className={`data-table min-w-[900px] ${CELL}`}>
            <thead>
              <tr>
                <th scope="col">Serviço da Linha de Balanço</th>
                <th scope="col">Blocos</th>
                <th scope="col">Atividade padrão</th>
                <th scope="col">Origem</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(service => (
                <ServiceRow
                  key={service.id}
                  service={service}
                  groups={groups}
                  activityName={activityName}
                  canEdit={canEditWork}
                  busy={busy}
                  onSave={onSave}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ─── (c) Comparar obras ─────────────────────────────────────────────────────────────

const COMPARE_TONE: Record<CompareKind, string> = {
  par: 'bg-success-soft text-emerald-800 ring-success-ring',
  uma: 'bg-primary-soft text-primary-ink ring-primary-ring',
  nenhuma: 'bg-slate-100 text-slate-600 ring-slate-200',
};

function ComparePanel({ data }: { data: SupplyCatalogData }) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<'todas' | CompareKind>('todas');
  const schedule = useScheduleWorks(data.works, open);
  const works = scheduleWorksOf(schedule);
  const compared = useMemo(() => (works ? compareWorks(data.catalog.activities, works) : undefined), [works, data.catalog.activities]);
  const counts = compared ? compareCounts(compared.groups) : undefined;
  const outside = works ? works.filter(w => !w.inSchedule) : [];
  return (
    <details data-tour="config-comparar-obras" className="group panel relative p-5" onToggle={e => setOpen(e.currentTarget.open)}>
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 text-sm font-bold text-slate-800 [&::-webkit-details-marker]:hidden">
        <ChevronDown size={16} className="text-slate-500 transition-transform group-open:rotate-180" aria-hidden />
        <GitCompare size={16} className="text-primary" aria-hidden />
        Comparar obras
        <span className="text-xs font-normal text-slate-500">as atividades padrão lado a lado nas obras do cronograma</span>
      </summary>
      <div className="mt-4 space-y-3">
        {schedule.status === 'loading' && (
          <p role="status" className="text-sm text-slate-500">
            Lendo as obras… ({schedule.done} de {schedule.total})
          </p>
        )}
        {compared && counts && (
          <>
            {compared.columns.length === 0 ? (
              <p className="text-sm text-slate-600">
                Nenhuma obra no cronograma ainda: a obra entra quando tem pelo menos um serviço ligado no de-para acima.
              </p>
            ) : (
              <>
                <div role="group" aria-label="Mostrar" className="inline-flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
                  {COMPARE_FILTERS.map(option => (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={filter === option.id}
                      onClick={() => setFilter(option.id)}
                      className={`rounded-md px-3 py-1.5 text-sm font-semibold transition-colors ${
                        filter === option.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                      }`}
                    >
                      {option.label} · {counts[option.id]}
                    </button>
                  ))}
                </div>
                <div className="relative overflow-x-auto custom-scrollbar" role="region" aria-label="Comparar obras" tabIndex={0}>
                  <table className={`data-table ${CELL}`} style={{ minWidth: `${360 + compared.columns.length * 240}px` }}>
                    <thead>
                      <tr>
                        <th scope="col">Atividade padrão</th>
                        {compared.columns.map(w => (
                          <th key={w.workId} scope="col">
                            <span className="inline-flex items-center gap-1.5">
                              <WorkBadge code={w.code} name={w.name} />
                              <span className="normal-case tracking-normal">{w.name}</span>
                            </span>
                          </th>
                        ))}
                        <th scope="col">Situação</th>
                      </tr>
                    </thead>
                    {compared.groups.map(group => {
                      const rows = group.rows.filter(r => filter === 'todas' || r.kind === filter);
                      if (!rows.length) return null;
                      return (
                        <tbody key={group.stage}>
                          <tr className="bg-slate-50">
                            <th scope="rowgroup" colSpan={compared.columns.length + 2} className="text-xs font-bold text-slate-600">
                              {group.stage}
                            </th>
                          </tr>
                          {rows.map(r => (
                            <tr key={r.activity.id}>
                              <th scope="row">
                                {r.activity.code && (
                                  <span className="mr-1.5 text-[11px] font-bold text-primary-ink">{r.activity.code}</span>
                                )}
                                {r.activity.name}
                              </th>
                              {r.cells.map(cell => (
                                <td key={cell.workId} className="text-xs">
                                  {cell.services.length ? (
                                    <ul className="space-y-0.5">
                                      {cell.services.map(s => (
                                        <li key={s.name} className="text-slate-700">
                                          {s.name}
                                          {s.blocks === 0 && <span className="ml-1 font-semibold text-amber-800">sem bloco</span>}
                                        </li>
                                      ))}
                                    </ul>
                                  ) : (
                                    <span className="text-slate-500">{cell.excluded ? 'não se aplica' : 'não tem esta atividade'}</span>
                                  )}
                                  {cell.excluded && cell.services.length > 0 && (
                                    <span className="mt-0.5 block italic text-slate-500">não se aplica nesta obra</span>
                                  )}
                                </td>
                              ))}
                              <td>
                                <Chip tone={COMPARE_TONE[r.kind]}>{r.label}</Chip>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      );
                    })}
                  </table>
                </div>
              </>
            )}
            {outside.length > 0 && (
              <p className="text-xs text-slate-500">
                Fora do cronograma (nenhum serviço ligado ainda): {outside.map(w => `${w.code} · ${w.name}`).join(', ')}.
              </p>
            )}
            {schedule.status === 'ready' && schedule.failed.length > 0 && (
              <p className="text-xs text-warning">Não foi possível ler: {schedule.failed.map(w => w.code).join(', ')}.</p>
            )}
          </>
        )}
      </div>
    </details>
  );
}

// ─── A seção ────────────────────────────────────────────────────────────────────────

export function StandardActivitySettings({ quiet = false }: { quiet?: boolean }) {
  const state = useSupplyCatalog();
  if (state.status === 'hidden') return null;
  if (state.status === 'loading')
    return quiet ? null : (
      <SectionSkeleton id="macrofluxo" title="Macrofluxo padrão" icon={<Workflow size={16} className="text-primary" aria-hidden />} />
    );
  return (
    <section id="macrofluxo" data-tour="config-macrofluxo" aria-labelledby="macrofluxo-title" className="relative scroll-mt-24">
      <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
        <h2 id="macrofluxo-title" className="flex items-center gap-2 text-sm font-bold text-slate-800">
          <Workflow size={16} className="text-primary" aria-hidden />
          Macrofluxo padrão
        </h2>
        <HelpNote title="Como funciona: macrofluxo padrão" compact>
          <p>
            <strong>Atividades padrão.</strong> Um cadastro único das atividades da ATR (sigla, nome, etapa da obra e ordem). As setas mudam
            a ordem dentro da etapa. Atividade não se exclui: desativa, e as ligações dela ficam guardadas.
          </p>
          <p>
            <strong>De-para por obra.</strong> Cada serviço da Linha de Balanço da obra aponta para uma atividade padrão ou fica fora do
            padrão. A origem diz de onde veio: ligado na obra, pelo fluxo lançado (a obra lançada por fluxo padrão já nasce ligada) ou
            sugestão pelo nome, que só vale depois de confirmada. &quot;— sem ligação&quot; apaga a ligação gravada e o serviço volta ao
            fluxo ou à sugestão.
          </p>
          <p>
            <strong>Quem entra no cronograma.</strong> A obra com pelo menos um serviço ligado. Edita o de-para quem tem o módulo
            Suprimentos ou o Longo prazo da obra.
          </p>
          <p>
            <strong>Comparar obras</strong> põe as obras do cronograma lado a lado: par direto quando duas obras ou mais têm a atividade.
          </p>
        </HelpNote>
      </div>
      <p className="mb-4 text-sm text-slate-500">As atividades padrão da ATR e a ligação de cada serviço da Linha de Balanço a elas.</p>
      {state.status !== 'ready' ? (
        <CatalogNotice state={state} />
      ) : (
        <div className="space-y-4">
          <ActivitiesPanel data={state.data} />
          <DeParaPanel data={state.data} />
          <ComparePanel data={state.data} />
        </div>
      )}
    </section>
  );
}
