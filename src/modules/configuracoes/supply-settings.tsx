'use client';
import { useEffect, useId, useMemo, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { Boxes, Check, ListTree, Package, Pencil, Plus, RefreshCw, Undo2, X } from 'lucide-react';
import { RESTRICTED_MODULE_MESSAGE } from '@/application/module-access';
import {
  INTERNAL_STEPS,
  INTERNAL_STEP_LABELS,
  SUPPLY_KINDS,
  SUPPLY_KIND_LABELS,
  SUPPLY_KIND_TAGS,
  SUPPLY_LIMITS,
  internalDays,
  internalProfileOf,
  type InternalProfile,
  type SupplyItem,
  type SupplyItemOverride,
  type SupplyKind,
} from '@/domain/supply';
import {
  errorText,
  fetchSupplyCatalog,
  fetchSupplyHistory,
  fetchSupplyWork,
  saveRecipe,
  saveSupplyItem,
  saveSupplyOverride,
  type SupplyCatalogResponse,
  type SupplyHistoryEvent,
} from '@/modules/suprimentos/api';
import { Chip, TAG_TONE } from '@/modules/pendencias/parts';
import { HelpNote } from '@/modules/layout/help-note';
import { useToast } from '@/modules/layout/toast';
import { Callout } from '@/modules/planejamento/ui';
import { formatTimestamp } from '@/shared/format';
import {
  EMPTY_ITEM_FORM,
  activeRecipeCount,
  formInternalDays,
  formTotal,
  groupItemsByKind,
  isItemDirty,
  itemFormOf,
  itemOverrides,
  itemTotal,
  itemUsage,
  linkableItems,
  parseItemForm,
  parseOverrideForm,
  pickActivity,
  profileLabel,
  profilesExplanation,
  recipeCountLabel,
  recipeItemIds,
  recipeItemsOf,
  recipeWith,
  recipeWithout,
  stepsBreakdown,
  withProfile,
  withStep,
  workdaysShort,
  workdaysText,
  worksWithoutOverride,
  type ItemForm,
  type OverrideChip,
  type OverrideForm,
  type WorkRef,
} from './supply-settings-model';
import {
  activitiesByStage,
  blocksLabel,
  byWorkCode,
  dateRangeText,
  filterStageGroups,
  scheduleWorkOf,
  whereActivityAppears,
  type ScheduleWork,
} from './standard-activities-model';

/** Configurações › Suprimentos (cronograma de suprimentos, 15/12/2026, Telas 2 e 3 do modelo aprovado "Cronograma de
 * suprimentos", regras 5 a 7 de `src/domain/supply.ts`). Substitui a seção "Pacotes de compra" da central de 09/12.
 *  - Insumos e lead times: cadastro único, por tipo (EQP, MAT, MO), com o fluxo interno (Padrão, Crítico ou os dias de
 *    cada etapa), os dias do fornecedor depois da assinatura, a fonte, o lead time próprio de cada obra e onde o insumo é
 *    usado. Grava linha a linha; o histórico do cadastro fica embaixo.
 *  - Insumos por atividade: a receita de cada atividade padrão, para todas as obras, com "onde aparece" nas obras do
 *    cronograma. A exceção de uma obra só fica no painel do bloco da Linha de Balanço.
 * Lê `GET /api/suprimentos/catalogo` (módulo Suprimentos, que continua com a chave `compras`): a rota decide, e a seção
 * só aparece para quem ela aceita (403 → nada; `available: false` → o aviso da migração 0078). Edita quem tem
 * `canEdit`. Depois de cada gravação a tela relê o catálogo. O catálogo é lido uma vez para esta seção e para
 * Macrofluxo padrão (`standard-activities.tsx`), pelo `useSupplyCatalog`. */

// ─── Estado compartilhado: o catálogo e as obras do cronograma ──────────────────────

function createStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    initial,
    get: () => value,
    set(next: T) {
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type SupplyCatalogData = Extract<SupplyCatalogResponse, { available: true }>;
export type CatalogState =
  | { status: 'loading' }
  /** A rota negou (403): a pessoa não tem o módulo Suprimentos. */
  | { status: 'hidden' }
  | { status: 'error'; message: string }
  | { status: 'unavailable'; message: string }
  /** `reloadError`: a releitura depois de gravar falhou; a tela continua com o que tinha. */
  | { status: 'ready'; data: SupplyCatalogData; reloadError?: string };

const catalogStore = createStore<CatalogState>({ status: 'loading' });
let catalogRun = 0;
let catalogInflight: Promise<void> | undefined;

/** 403 da rota ou do proxy (a mensagem é a de `RESTRICTED_MODULE_MESSAGE`; o `status` vale se o cliente passar a
 * levá-lo no erro). */
const isForbidden = (cause: unknown) =>
  (typeof cause === 'object' && cause !== null && (cause as { status?: unknown }).status === 403) ||
  (cause instanceof Error && cause.message === RESTRICTED_MODULE_MESSAGE);

/** Relê o catálogo. Sem `force`, aproveita a leitura em andamento; com `force` (depois de gravar), começa outra, e
 * só a resposta mais nova vale. */
export function reloadSupplyCatalog(force = false): Promise<void> {
  if (catalogInflight && !force) return catalogInflight;
  const run = ++catalogRun;
  const promise: Promise<void> = fetchSupplyCatalog()
    .then(body => {
      if (run !== catalogRun) return;
      catalogStore.set(body.available ? { status: 'ready', data: body } : { status: 'unavailable', message: body.message });
    })
    .catch((cause: unknown) => {
      if (run !== catalogRun) return;
      const current = catalogStore.get();
      if (isForbidden(cause)) catalogStore.set({ status: 'hidden' });
      else if (current.status === 'ready')
        catalogStore.set({ ...current, reloadError: errorText(cause, 'Falha na comunicação com o servidor.') });
      else catalogStore.set({ status: 'error', message: errorText(cause, 'Falha na comunicação com o servidor.') });
    })
    .finally(() => {
      if (catalogInflight === promise) catalogInflight = undefined;
    });
  catalogInflight = promise;
  return promise;
}

/** O catálogo de Configurações › Suprimentos e › Macrofluxo padrão: uma leitura para as duas seções, refeita a cada
 * vez que a tela abre (mostrando o que já tinha enquanto isso). */
export function useSupplyCatalog(): CatalogState {
  const state = useSyncExternalStore(catalogStore.subscribe, catalogStore.get, () => catalogStore.initial);
  useEffect(() => {
    void reloadSupplyCatalog();
  }, []);
  return state;
}

/** As obras liberadas, lidas uma a uma por `GET /api/suprimentos/obra`: os serviços ligados a cada atividade (com e
 * sem bloco) para o "Onde aparece" e o "Comparar obras". Só as que estão no cronograma (D7) entram nas telas. */
export type ScheduleState =
  | { status: 'idle' }
  /** `previous`: o que já estava lido, mostrado enquanto a releitura não termina. */
  | { status: 'loading'; key: string; done: number; total: number; previous?: ScheduleWork[] }
  | { status: 'ready'; key: string; at: number; works: ScheduleWork[]; failed: WorkRef[] };

const scheduleStore = createStore<ScheduleState>({ status: 'idle' });
let scheduleRun = 0;
/** Depois disso, abrir a tela de novo relê as obras. */
const SCHEDULE_MAX_AGE_MS = 2 * 60_000;
const worksKey = (works: readonly WorkRef[]) =>
  works
    .map(w => w.workId)
    .sort()
    .join('|');

async function eachLimited<T>(items: readonly T[], limit: number, fn: (item: T) => Promise<void>) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

export function ensureScheduleWorks(works: readonly WorkRef[], force = false) {
  const key = worksKey(works);
  const current = scheduleStore.get();
  const fresh = current.status === 'loading' || (current.status === 'ready' && Date.now() - current.at < SCHEDULE_MAX_AGE_MS);
  if (!force && current.status !== 'idle' && current.key === key && fresh) return;
  const run = ++scheduleRun;
  const loaded: ScheduleWork[] = [];
  const failed: WorkRef[] = [];
  let done = 0;
  const previous = current.status === 'ready' ? current.works : current.status === 'loading' ? current.previous : undefined;
  scheduleStore.set({ status: 'loading', key, done, total: works.length, previous });
  void eachLimited(works, 3, async work => {
    try {
      const body = await fetchSupplyWork(work.workId);
      if (body.available) loaded.push(scheduleWorkOf(body));
      else failed.push(work);
    } catch {
      failed.push(work);
    }
    done++;
    if (run === scheduleRun) scheduleStore.set({ status: 'loading', key, done, total: works.length, previous });
  }).then(() => {
    if (run === scheduleRun) scheduleStore.set({ status: 'ready', key, at: Date.now(), works: loaded.sort(byWorkCode), failed });
  });
}

/** As obras para mostrar: as lidas, ou as da leitura anterior enquanto a nova não termina. */
export const scheduleWorksOf = (state: ScheduleState): ScheduleWork[] | undefined =>
  state.status === 'ready' ? state.works : state.status === 'loading' ? state.previous : undefined;

/** Depois de gravar o de-para de uma obra, a leitura nova dela substitui a antiga nas duas telas. */
export function putScheduleWork(work: ScheduleWork) {
  const current = scheduleStore.get();
  if (current.status !== 'ready') return;
  scheduleStore.set({ ...current, works: [...current.works.filter(w => w.workId !== work.workId), work].sort(byWorkCode) });
}

export function useScheduleWorks(works: readonly WorkRef[] | undefined, enabled: boolean): ScheduleState {
  const state = useSyncExternalStore(scheduleStore.subscribe, scheduleStore.get, () => scheduleStore.initial);
  useEffect(() => {
    if (enabled && works) ensureScheduleWorks(works);
  }, [enabled, works]);
  return state;
}

// ─── Peças ──────────────────────────────────────────────────────────────────────────

export function KindChip({ kind }: { kind: SupplyKind }) {
  return (
    <Chip tone={TAG_TONE[kind]} title={SUPPLY_KIND_LABELS[kind]}>
      {SUPPLY_KIND_TAGS[kind]}
    </Chip>
  );
}

/** A sigla da obra num selo escuro, com o nome no `title`. */
export function WorkBadge({ code, name }: { code: string; name: string }) {
  return (
    <span title={name} className="inline-flex shrink-0 rounded-md bg-slate-700 px-1.5 text-[11px] font-bold leading-[18px] text-white">
      {code}
    </span>
  );
}

/** O aviso do estado do catálogo: erro com "Tentar de novo", migração faltando ou releitura que falhou. */
export function CatalogNotice({ state }: { state: Exclude<CatalogState, { status: 'loading' } | { status: 'hidden' }> }) {
  const [retrying, setRetrying] = useState(false);
  const retry = async () => {
    setRetrying(true);
    await reloadSupplyCatalog(true);
    setRetrying(false);
  };
  const button = (
    <button type="button" className="button-ghost" onClick={retry} disabled={retrying}>
      <RefreshCw size={15} aria-hidden className={retrying ? 'animate-spin' : ''} />
      {retrying ? 'Tentando…' : 'Tentar de novo'}
    </button>
  );
  if (state.status === 'unavailable') return <Callout tone="warning">{state.message}</Callout>;
  if (state.status === 'error')
    return (
      <div className="space-y-3">
        <Callout tone="danger" role="alert">
          Não foi possível ler o cadastro de suprimentos. {state.message}
        </Callout>
        {button}
      </div>
    );
  if (!state.reloadError) return null;
  return (
    <div className="mb-4 space-y-3">
      <Callout tone="warning" role="alert">
        A gravação foi feita, mas a tela não conseguiu reler o cadastro. {state.reloadError}
      </Callout>
      {button}
    </div>
  );
}

export function SectionSkeleton({ id, title, icon }: { id: string; title: string; icon: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-loading`} className="panel scroll-mt-24 p-5">
      <h2 id={`${id}-loading`} className="flex items-center gap-2 text-sm font-bold text-slate-800">
        {icon}
        {title}
      </h2>
      <div className="mt-3 space-y-2" role="status" aria-label={`Carregando ${title}`}>
        <div className="skeleton h-4 w-1/3" aria-hidden />
        <div className="skeleton h-4 w-1/2" aria-hidden />
      </div>
    </section>
  );
}

const COLUMNS = 10;
const SMALL_FIELD = 'field py-1 text-sm';

/** Os dias de cada etapa do fluxo interno (Personalizado ou "etapas"). */
function StepsFields({
  form,
  onChange,
  disabled,
  legend,
}: {
  form: ItemForm;
  onChange: (form: ItemForm) => void;
  disabled?: boolean;
  legend: string;
}) {
  const internal = formInternalDays(form);
  return (
    <fieldset className="flex flex-wrap items-end gap-3" disabled={disabled}>
      <legend className="mb-2 text-xs font-semibold text-slate-600">{legend}</legend>
      {INTERNAL_STEPS.map(step => (
        <label key={step} className="block text-xs font-semibold text-slate-600">
          <span className="mb-1 block">{INTERNAL_STEP_LABELS[step]}</span>
          <input
            className={`${SMALL_FIELD} w-20 text-right`}
            type="number"
            inputMode="numeric"
            min={0}
            max={SUPPLY_LIMITS.days}
            step={1}
            value={form.steps[step]}
            onChange={e => onChange(withStep(form, step, e.target.value))}
          />
        </label>
      ))}
      <p className="pb-1.5 text-xs text-slate-600">
        = <strong className="text-slate-800">{internal ?? '—'}</strong> dias úteis de fluxo interno
      </p>
    </fieldset>
  );
}

function ProfileSelect({
  form,
  onChange,
  label,
  className = '',
  disabled,
}: {
  form: ItemForm;
  onChange: (profile: InternalProfile) => void;
  label: string;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <select
      className={`${SMALL_FIELD} ${className}`}
      value={form.profile}
      aria-label={label}
      disabled={disabled}
      onChange={e => onChange(e.target.value as InternalProfile)}
    >
      <option value="padrao">{profileLabel('padrao')}</option>
      <option value="critico">{profileLabel('critico')}</option>
      <option value="personalizado">
        {profileLabel('personalizado', form.profile === 'personalizado' ? formInternalDays(form) : undefined)}
      </option>
    </select>
  );
}

function KindSelect({
  value,
  onChange,
  label,
  disabled,
}: {
  value: SupplyKind;
  onChange: (kind: SupplyKind) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <select
      className={`${SMALL_FIELD} w-40`}
      value={value}
      aria-label={label}
      disabled={disabled}
      onChange={e => onChange(e.target.value as SupplyKind)}
    >
      {SUPPLY_KINDS.map(kind => (
        <option key={kind} value={kind}>
          {SUPPLY_KIND_TAGS[kind]} · {SUPPLY_KIND_LABELS[kind]}
        </option>
      ))}
    </select>
  );
}

// ─── Insumos e lead times ───────────────────────────────────────────────────────────

function NewItemForm({ onClose }: { onClose: () => void }) {
  const { toast } = useToast();
  const [form, setForm] = useState<ItemForm>(EMPTY_ITEM_FORM);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const total = formTotal(form);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const parsed = parseItemForm(form);
    if (!parsed.ok) {
      setError(parsed.message);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await saveSupplyItem(parsed.input);
      await reloadSupplyCatalog(true);
      toast({ title: `Insumo "${parsed.input.name}" cadastrado.`, tone: 'success' });
      onClose();
    } catch (cause) {
      setError(errorText(cause, 'Não foi possível cadastrar o insumo.'));
      setBusy(false);
    }
  };
  return (
    <form
      aria-label="Novo insumo"
      className="mt-4 space-y-3 rounded-xl border border-primary-ring bg-primary-soft/40 p-4"
      onSubmit={submit}
    >
      <div className="flex flex-wrap items-end gap-3">
        <label className="block min-w-0 flex-1 basis-56 text-xs font-semibold text-slate-600">
          <span className="mb-1 block">Insumo</span>
          <input
            className="field"
            required
            autoFocus
            maxLength={SUPPLY_LIMITS.name}
            placeholder="Ex.: Elevadores definitivos"
            value={form.name}
            disabled={busy}
            onChange={e => setForm({ ...form, name: e.target.value })}
          />
        </label>
        <label className="block text-xs font-semibold text-slate-600">
          <span className="mb-1 block">Tipo</span>
          <KindSelect value={form.kind} label="Tipo do insumo novo" disabled={busy} onChange={kind => setForm({ ...form, kind })} />
        </label>
        <label className="block text-xs font-semibold text-slate-600">
          <span className="mb-1 block">Fluxo interno</span>
          <ProfileSelect
            form={form}
            label="Fluxo interno do insumo novo"
            className="w-48"
            disabled={busy}
            onChange={p => setForm(withProfile(form, p))}
          />
        </label>
        <label className="block text-xs font-semibold text-slate-600">
          <span className="mb-1 block">Fornecedor (dias úteis)</span>
          <input
            className="field w-28 text-right"
            type="number"
            inputMode="numeric"
            required
            min={0}
            max={SUPPLY_LIMITS.days}
            step={1}
            value={form.supplierDays}
            disabled={busy}
            onChange={e => setForm({ ...form, supplierDays: e.target.value })}
          />
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={form.supplierConfirmed}
            disabled={busy}
            onChange={e => setForm({ ...form, supplierConfirmed: e.target.checked })}
          />
          confirmado pelo fornecedor
        </label>
      </div>
      {form.profile === 'personalizado' && (
        <StepsFields form={form} onChange={setForm} disabled={busy} legend="Dias úteis de cada etapa do fluxo interno" />
      )}
      <label className="block text-xs font-semibold text-slate-600">
        <span className="mb-1 block">Fonte (de onde veio o número)</span>
        <input
          className="field"
          maxLength={SUPPLY_LIMITS.source}
          placeholder="Ex.: Planilha de prazos do Suprimentos, 15/12/2026"
          value={form.source}
          disabled={busy}
          onChange={e => setForm({ ...form, source: e.target.value })}
        />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-slate-700">
          Antecedência total: <strong>{total === undefined ? '—' : workdaysText(total)}</strong>
        </p>
        <div className="ml-auto flex gap-2">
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
      {error && (
        <p className="text-sm font-medium text-danger" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/** O lead time próprio de uma obra: obra (só no novo), dias do fornecedor e fonte. */
function OverrideEditor({
  item,
  chip,
  options,
  onClose,
}: {
  item: SupplyItem;
  chip?: OverrideChip;
  options: WorkRef[];
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [form, setForm] = useState<OverrideForm>({
    workId: chip?.workId ?? '',
    supplierDays: chip ? String(chip.supplierDays) : '',
    source: chip?.source ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const parsed = parseOverrideForm(item.id, form);
    if (!parsed.ok) {
      setError(parsed.message);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await saveSupplyOverride(parsed.command);
      await reloadSupplyCatalog(true);
      const work = chip ?? options.find(w => w.workId === form.workId);
      toast({ title: `Lead time de ${item.name} em ${work?.name ?? 'obra'} gravado.`, tone: 'success' });
      onClose();
    } catch (cause) {
      setError(errorText(cause, 'Não foi possível gravar o lead time da obra.'));
      setBusy(false);
    }
  };
  return (
    <form
      className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2"
      onSubmit={submit}
      aria-label={`Lead time de ${item.name} numa obra`}
    >
      {chip ? (
        <p className="text-xs font-semibold text-slate-700">{chip.name}</p>
      ) : (
        <label className="block text-[11px] font-semibold text-slate-600">
          <span className="mb-0.5 block">Obra</span>
          <select
            className={`${SMALL_FIELD} w-full`}
            required
            value={form.workId}
            disabled={busy}
            onChange={e => setForm({ ...form, workId: e.target.value })}
          >
            <option value="">Escolha…</option>
            {options.map(w => (
              <option key={w.workId} value={w.workId}>
                {w.code} · {w.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="block text-[11px] font-semibold text-slate-600">
        <span className="mb-0.5 block">Fornecedor nesta obra (dias úteis)</span>
        <input
          className={`${SMALL_FIELD} w-24 text-right`}
          type="number"
          inputMode="numeric"
          required
          min={0}
          max={SUPPLY_LIMITS.days}
          step={1}
          value={form.supplierDays}
          disabled={busy}
          onChange={e => setForm({ ...form, supplierDays: e.target.value })}
        />
      </label>
      <label className="block text-[11px] font-semibold text-slate-600">
        <span className="mb-0.5 block">Fonte</span>
        <input
          className={`${SMALL_FIELD} w-full`}
          maxLength={SUPPLY_LIMITS.source}
          value={form.source}
          disabled={busy}
          onChange={e => setForm({ ...form, source: e.target.value })}
        />
      </label>
      <div className="flex gap-1">
        <button type="submit" className="button px-2.5 py-1 text-xs" disabled={busy}>
          {busy ? 'Gravando…' : 'Salvar'}
        </button>
        <button type="button" className="button-ghost px-2.5 py-1 text-xs" disabled={busy} onClick={onClose}>
          Cancelar
        </button>
      </div>
      {error && (
        <p className="text-xs font-medium text-danger" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/** Coluna "Por obra": os chips "TAU 171 d.u." (antecedência total na obra), com editar e tirar, e o "+ obra". */
function OverrideCell({
  item,
  overrides,
  works,
  canEdit,
}: {
  item: SupplyItem;
  overrides: SupplyItemOverride[];
  works: WorkRef[];
  canEdit: boolean;
}) {
  const { toast } = useToast();
  const chips = itemOverrides(item, overrides, works);
  const options = worksWithoutOverride(item.id, overrides, works);
  /** `'new'` = "+ obra" aberto; id da obra = editando aquele chip. */
  const [editing, setEditing] = useState<string>();
  const [removing, setRemoving] = useState<string>();
  const [error, setError] = useState('');
  const remove = async (chip: OverrideChip) => {
    if (removing) return;
    setRemoving(chip.workId);
    setError('');
    try {
      await saveSupplyOverride({ itemId: item.id, workId: chip.workId, supplierDays: null, source: '' });
      await reloadSupplyCatalog(true);
      toast({ title: `${chip.name} volta ao lead time geral de ${item.name}.`, tone: 'success' });
    } catch (cause) {
      setError(errorText(cause, 'Não foi possível tirar o lead time da obra.'));
    } finally {
      setRemoving(undefined);
    }
  };
  const editingChip = chips.find(c => c.workId === editing);
  return (
    <div className="min-w-44 space-y-1.5">
      {chips.length > 0 ? (
        <ul className="flex flex-wrap gap-1">
          {chips.map(chip => (
            <li
              key={chip.workId}
              title={`${chip.name}: fornecedor ${workdaysShort(chip.supplierDays)} nesta obra${chip.source ? ` · ${chip.source}` : ''}`}
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white py-0.5 pl-2 pr-1 text-[11px] text-slate-700"
            >
              <span className="font-bold">{chip.code}</span>
              <span className="tabular-nums">{workdaysShort(chip.total)}</span>
              {canEdit && (
                <>
                  <button
                    type="button"
                    className="rounded-full p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-50"
                    aria-label={`Editar o lead time de ${item.name} em ${chip.name}`}
                    disabled={Boolean(removing) || editing !== undefined}
                    onClick={() => setEditing(chip.workId)}
                  >
                    <Pencil size={11} aria-hidden />
                  </button>
                  <button
                    type="button"
                    className="rounded-full p-0.5 text-slate-500 hover:bg-danger-soft hover:text-danger disabled:opacity-50"
                    aria-label={`Tirar o lead time próprio de ${item.name} em ${chip.name}`}
                    disabled={Boolean(removing) || editing !== undefined}
                    onClick={() => remove(chip)}
                  >
                    <X size={11} aria-hidden />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : (
        editing === undefined && <span className="text-xs text-slate-500">—</span>
      )}
      {canEdit && editing === undefined && options.length > 0 && (
        <button
          type="button"
          className="text-xs font-semibold text-primary hover:underline disabled:opacity-50"
          disabled={Boolean(removing)}
          onClick={() => setEditing('new')}
          aria-label={`+ obra: lead time próprio de ${item.name} numa obra`}
        >
          + obra
        </button>
      )}
      {editing !== undefined && <OverrideEditor item={item} chip={editingChip} options={options} onClose={() => setEditing(undefined)} />}
      {error && (
        <p className="text-xs font-medium text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Uma linha da tabela: com `canEdit`, os campos ficam abertos e "Salvar" aparece quando algo mudou. A linha é
 * recriada quando o insumo muda no banco (`key` com o `updatedAt`), o que limpa o rascunho. */
function ItemRow({
  item,
  usage,
  overrides,
  works,
  canEdit,
}: {
  item: SupplyItem;
  usage: string[];
  overrides: SupplyItemOverride[];
  works: WorkRef[];
  canEdit: boolean;
}) {
  const { toast } = useToast();
  const [form, setForm] = useState<ItemForm>(() => itemFormOf(item));
  const [stepsOpen, setStepsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const stepsId = useId();
  const dirty = canEdit && isItemDirty(form, item);
  const total = formTotal(form);
  const internal = formInternalDays(form);
  const muted = !item.active;

  const save = async () => {
    if (busy) return;
    const parsed = parseItemForm(form);
    if (!parsed.ok) {
      setError(parsed.message);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await saveSupplyItem({ id: item.id, ...parsed.input });
      await reloadSupplyCatalog(true);
      toast({ title: `Insumo "${parsed.input.name}" gravado.`, tone: 'success' });
    } catch (cause) {
      setError(errorText(cause, 'Não foi possível gravar o insumo.'));
    } finally {
      setBusy(false);
    }
  };
  const undo = () => {
    setForm(itemFormOf(item));
    setError('');
  };

  if (!canEdit)
    return (
      <tr className={muted ? 'text-slate-500' : undefined}>
        <th scope="row" className={muted ? 'font-medium text-slate-500' : undefined}>
          {item.name}
        </th>
        <td>
          <KindChip kind={item.kind} />
        </td>
        <td className="whitespace-nowrap" title={stepsBreakdown(item.stepDays)}>
          {profileLabel(internalProfileOf(item.stepDays), internalDays(item.stepDays))}
          <span className="block text-[11px] text-slate-500">{stepsBreakdown(item.stepDays)}</span>
        </td>
        <td className="whitespace-nowrap">
          {workdaysShort(item.supplierDays)}
          {!item.supplierConfirmed && <span className="ml-1.5 text-xs font-semibold text-warning">a confirmar</span>}
        </td>
        <td className="whitespace-nowrap font-semibold tabular-nums text-slate-800">{workdaysShort(itemTotal(item))}</td>
        <td className="max-w-56 text-xs">{item.source || '—'}</td>
        <td>
          <OverrideCell item={item} overrides={overrides} works={works} canEdit={false} />
        </td>
        <td className="max-w-52 text-xs">{usage.length ? usage.join(', ') : '—'}</td>
        <td className="text-xs">{item.active ? 'Ativo' : 'Inativo'}</td>
        <td />
      </tr>
    );

  return (
    <>
      <tr className={muted ? 'text-slate-500' : undefined}>
        <th scope="row" className="min-w-48">
          <input
            className={`${SMALL_FIELD} w-full`}
            value={form.name}
            maxLength={SUPPLY_LIMITS.name}
            required
            aria-label={`Nome do insumo ${item.name}`}
            disabled={busy}
            onChange={e => setForm({ ...form, name: e.target.value })}
          />
        </th>
        <td>
          <KindSelect value={form.kind} label={`Tipo de ${item.name}`} disabled={busy} onChange={kind => setForm({ ...form, kind })} />
        </td>
        <td>
          <div className="flex items-center gap-1">
            <ProfileSelect
              form={form}
              className="w-44"
              disabled={busy}
              label={`Fluxo interno de ${item.name}`}
              onChange={profile => {
                setForm(withProfile(form, profile));
                if (profile === 'personalizado') setStepsOpen(true);
              }}
            />
            <button
              type="button"
              className="button-ghost px-2 py-1 text-xs"
              aria-expanded={stepsOpen}
              aria-controls={stepsOpen ? stepsId : undefined}
              aria-label={`Etapas do fluxo interno de ${item.name}`}
              onClick={() => setStepsOpen(open => !open)}
            >
              etapas
            </button>
          </div>
        </td>
        <td>
          <div className="flex min-w-44 flex-wrap items-center gap-x-1.5 gap-y-1">
            <input
              className={`${SMALL_FIELD} w-20 text-right`}
              type="number"
              inputMode="numeric"
              min={0}
              max={SUPPLY_LIMITS.days}
              step={1}
              value={form.supplierDays}
              aria-label={`Dias do fornecedor de ${item.name}, em dias úteis depois da assinatura`}
              disabled={busy}
              onChange={e => setForm({ ...form, supplierDays: e.target.value })}
            />
            <span className="text-xs text-slate-500">d.u.</span>
            <label className="flex items-center gap-1 text-[11px] text-slate-600">
              <input
                type="checkbox"
                checked={form.supplierConfirmed}
                disabled={busy}
                onChange={e => setForm({ ...form, supplierConfirmed: e.target.checked })}
              />
              confirmado pelo fornecedor
            </label>
            {!form.supplierConfirmed && <span className="text-[11px] font-semibold text-warning">a confirmar</span>}
          </div>
        </td>
        <td className="whitespace-nowrap tabular-nums">
          <strong className="text-slate-800">{total === undefined ? '—' : workdaysShort(total)}</strong>
          {internal !== undefined && total !== undefined && (
            <span className="block text-[11px] text-slate-500">
              {internal} + {total - internal}
            </span>
          )}
        </td>
        <td>
          <input
            className={`${SMALL_FIELD} w-56`}
            value={form.source}
            maxLength={SUPPLY_LIMITS.source}
            placeholder="De onde veio o número"
            title={form.source}
            aria-label={`Fonte do lead time de ${item.name}`}
            disabled={busy}
            onChange={e => setForm({ ...form, source: e.target.value })}
          />
        </td>
        <td>
          <OverrideCell item={item} overrides={overrides} works={works} canEdit />
        </td>
        <td className="max-w-52 text-xs">{usage.length ? usage.join(', ') : '—'}</td>
        <td>
          <label className="flex items-center gap-1.5 text-xs text-slate-600">
            <input type="checkbox" checked={form.active} disabled={busy} onChange={e => setForm({ ...form, active: e.target.checked })} />
            Ativo
          </label>
        </td>
        <td>
          {dirty && (
            <div className="flex items-center justify-end gap-1">
              <button type="button" className="button px-3 py-1.5 text-xs" disabled={busy} onClick={save}>
                <Check size={14} aria-hidden />
                {busy ? 'Gravando…' : 'Salvar'}
              </button>
              <button
                type="button"
                className="button-ghost px-2 py-1.5 text-xs"
                disabled={busy}
                onClick={undo}
                aria-label={`Desfazer as mudanças em ${item.name}`}
              >
                <Undo2 size={14} aria-hidden />
              </button>
            </div>
          )}
        </td>
      </tr>
      {stepsOpen && (
        <tr id={stepsId} className="bg-slate-50/70">
          <td colSpan={COLUMNS} className="py-3">
            <StepsFields
              form={form}
              onChange={setForm}
              disabled={busy}
              legend={`Fluxo interno de ${item.name}, em dias úteis de cada etapa`}
            />
          </td>
        </tr>
      )}
      {error && (
        <tr>
          <td colSpan={COLUMNS} className="py-2">
            <p className="text-xs font-medium text-danger" role="alert">
              {error}
            </p>
          </td>
        </tr>
      )}
    </>
  );
}

function HistoryPanel() {
  const [state, setState] = useState<
    { status: 'idle' } | { status: 'loading' } | { status: 'ready'; events: SupplyHistoryEvent[] } | { status: 'error'; message: string }
  >({ status: 'idle' });
  const [limit, setLimit] = useState(50);
  const load = async (n: number) => {
    setState({ status: 'loading' });
    try {
      const { events } = await fetchSupplyHistory(undefined, n);
      setState({ status: 'ready', events });
    } catch (cause) {
      setState({ status: 'error', message: errorText(cause, 'Não foi possível ler o histórico.') });
    }
  };
  return (
    <details
      className="mt-4 border-t border-slate-100 pt-3"
      onToggle={e => {
        if (e.currentTarget.open && state.status === 'idle') void load(limit);
      }}
    >
      <summary className="cursor-pointer text-xs font-semibold text-slate-600">
        Histórico do cadastro (insumos, lead times, insumos por atividade e macrofluxo)
      </summary>
      <div className="mt-3 space-y-2">
        {state.status === 'loading' && (
          <p role="status" className="text-xs text-slate-500">
            Lendo o histórico…
          </p>
        )}
        {state.status === 'error' && (
          <Callout tone="danger" role="alert">
            {state.message}
          </Callout>
        )}
        {state.status === 'ready' &&
          (state.events.length ? (
            <ol className="space-y-1.5 text-xs text-slate-700">
              {state.events.map(event => (
                <li key={event.id}>
                  <span className="tabular-nums text-slate-500">{formatTimestamp(event.at)}</span> ·{' '}
                  <span className="font-semibold">{event.authorName}</span> · {event.summary}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-xs text-slate-500">Nenhuma mudança registrada ainda.</p>
          ))}
        {(state.status === 'ready' || state.status === 'error') && (
          <div className="flex flex-wrap gap-2">
            {state.status === 'ready' && state.events.length >= limit && (
              <button
                type="button"
                className="button-ghost px-3 py-1.5 text-xs"
                onClick={() => {
                  setLimit(limit + 50);
                  void load(limit + 50);
                }}
              >
                Mostrar mais
              </button>
            )}
            <button type="button" className="button-ghost px-3 py-1.5 text-xs" onClick={() => load(limit)}>
              <RefreshCw size={13} aria-hidden />
              Atualizar
            </button>
          </div>
        )}
      </div>
    </details>
  );
}

function ItemsPanel({ data }: { data: SupplyCatalogData }) {
  const { catalog, works, canEdit } = data;
  const groups = useMemo(() => groupItemsByKind(catalog.items), [catalog.items]);
  const usage = useMemo(() => itemUsage(catalog), [catalog]);
  const [adding, setAdding] = useState(false);
  return (
    <div data-tour="config-suprimentos-insumos" className="panel relative p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="supply-items-title" className="flex items-center gap-2 text-sm font-bold text-slate-800">
          <Boxes size={16} className="text-primary" aria-hidden />
          Insumos e lead times
        </h3>
        {canEdit && (
          <button type="button" className="button" disabled={adding} onClick={() => setAdding(true)}>
            <Plus size={15} aria-hidden />
            Novo insumo
          </button>
        )}
      </div>
      <p className="mt-1 max-w-4xl text-sm text-slate-500">{profilesExplanation()}</p>
      {!canEdit && <p className="mt-2 text-xs text-slate-500">Só leitura: edita quem tem o módulo Suprimentos.</p>}
      {adding && <NewItemForm onClose={() => setAdding(false)} />}
      {catalog.items.length === 0 ? (
        <p className="mt-4 text-sm text-slate-700">Nenhum insumo cadastrado. Sem insumo, nenhuma atividade gera contratação.</p>
      ) : (
        <div className="relative mt-4 overflow-x-auto custom-scrollbar" role="region" aria-labelledby="supply-items-title" tabIndex={0}>
          <table className="data-table min-w-[1320px] [&_tbody_td]:px-2.5 [&_tbody_th]:px-2.5 [&_thead_th]:px-2.5">
            <thead>
              <tr>
                <th scope="col">Insumo</th>
                <th scope="col">Tipo</th>
                <th scope="col">Fluxo interno</th>
                <th scope="col">Fornecedor</th>
                <th scope="col">Total</th>
                <th scope="col">Fonte</th>
                <th scope="col">Por obra</th>
                <th scope="col">Usado em</th>
                <th scope="col">Ativo</th>
                <th scope="col">
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
            </thead>
            {groups.map(group => (
              <tbody key={group.kind}>
                <tr className="bg-slate-50">
                  <th scope="rowgroup" colSpan={COLUMNS} className="text-xs font-bold text-slate-600">
                    {SUPPLY_KIND_LABELS[group.kind]} · {SUPPLY_KIND_TAGS[group.kind]} · {group.items.length}
                  </th>
                </tr>
                {group.items.map(item => (
                  <ItemRow
                    key={`${item.id}:${item.updatedAt}`}
                    item={item}
                    usage={usage.get(item.id) ?? []}
                    overrides={catalog.overrides}
                    works={works}
                    canEdit={canEdit}
                  />
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-slate-500">
        Total = fluxo interno + fornecedor, no cadastro geral. Por obra: a antecedência total na obra que tem o prazo de fornecedor próprio.
        Insumo inativo sai do cronograma; as etapas já registradas ficam guardadas.
      </p>
      <HistoryPanel />
    </div>
  );
}

// ─── Insumos por atividade ──────────────────────────────────────────────────────────

function WhereItAppears({ activityId, schedule }: { activityId: string; schedule: ScheduleState }) {
  const works = scheduleWorksOf(schedule);
  if (schedule.status === 'idle') return null;
  if (!works)
    return (
      <p role="status" className="mt-3 text-xs text-slate-500">
        Lendo as obras do cronograma… ({schedule.status === 'loading' ? schedule.done : 0} de{' '}
        {schedule.status === 'loading' ? schedule.total : 0})
      </p>
    );
  const rows = whereActivityAppears(activityId, works);
  if (!rows.length) {
    // Sem obra lida, o bloco some (a leitura falhou); com obras lidas e nenhuma no cronograma, diz o caminho.
    if (!works.length) return null;
    return (
      <p className="mt-3 text-xs text-slate-500">
        Nenhuma obra no cronograma ainda: uma obra entra quando tem pelo menos um serviço ligado, no De-para por obra (Macrofluxo padrão,
        abaixo).
      </p>
    );
  }
  return (
    <div className="mt-3">
      <h5 className="text-xs font-bold text-slate-600">Onde aparece</h5>
      <ul className="mt-1.5 space-y-1.5 text-sm text-slate-700">
        {rows.map(row => (
          <li key={row.workId} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <WorkBadge code={row.code} name={row.name} />
            {row.excluded ? (
              <span className="text-xs italic text-slate-500">não se aplica nesta obra</span>
            ) : row.services.length ? (
              row.services.map(service => (
                <span key={service.name}>
                  “{service.name}”{' '}
                  {service.blocks ? (
                    <span className="text-xs text-slate-500">
                      {blocksLabel(service.blocks)}
                      {service.firstStart && service.lastFinish ? `, ${dateRangeText(service.firstStart, service.lastFinish)}` : ''}
                    </span>
                  ) : (
                    <span className="text-xs font-semibold text-amber-800">sem bloco</span>
                  )}
                </span>
              ))
            ) : (
              <span className="text-xs font-semibold text-amber-800">não tem esta atividade</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function RecipeDetail({ activityId, data, schedule }: { activityId: string; data: SupplyCatalogData; schedule: ScheduleState }) {
  const { toast } = useToast();
  const { catalog, canEdit } = data;
  const activity = catalog.activities.find(a => a.id === activityId);
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!activity) return null;
  const items = recipeItemsOf(catalog, activity.id);
  const ids = recipeItemIds(catalog.recipe, activity.id);
  const options = linkableItems(catalog, activity.id);
  const save = async (itemIds: string[], message: string) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await saveRecipe({ activityId: activity.id, itemIds });
      await reloadSupplyCatalog(true);
      setChoice('');
      toast({ title: message, tone: 'success' });
    } catch (cause) {
      setError(errorText(cause, 'Não foi possível gravar os insumos da atividade.'));
    } finally {
      setBusy(false);
    }
  };
  const nameOf = (id: string) => catalog.items.find(i => i.id === id)?.name ?? 'Insumo';
  return (
    <div>
      <h4 className="text-base font-bold text-slate-900">
        {activity.code && <span className="mr-1.5 text-xs font-bold text-primary-ink">{activity.code}</span>}
        {activity.name}
      </h4>
      <p className="text-xs text-slate-500">{activity.stage}</p>
      <WhereItAppears activityId={activity.id} schedule={schedule} />
      {items.length ? (
        <div
          className="relative mt-4 overflow-x-auto custom-scrollbar"
          role="region"
          aria-label={`Insumos de ${activity.name}`}
          tabIndex={0}
        >
          <table className="data-table min-w-[560px] [&_tbody_td]:px-2.5 [&_tbody_th]:px-2.5 [&_thead_th]:px-2.5">
            <thead>
              <tr>
                <th scope="col">Insumo</th>
                <th scope="col">Tipo</th>
                <th scope="col">Antecedência</th>
                <th scope="col">Fonte</th>
                {canEdit && (
                  <th scope="col">
                    <span className="sr-only">Tirar</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {items.map(item => {
                const chips = itemOverrides(item, catalog.overrides, data.works);
                return (
                  <tr key={item.id} className={item.active ? undefined : 'text-slate-500'}>
                    <th scope="row">
                      {item.name}
                      {!item.active && <span className="ml-1.5 text-xs font-normal italic text-slate-500">inativo</span>}
                    </th>
                    <td>
                      <KindChip kind={item.kind} />
                    </td>
                    <td className="whitespace-nowrap tabular-nums">
                      {workdaysShort(itemTotal(item))}
                      {chips.length > 0 && (
                        <span className="block text-[11px] text-slate-500">
                          {chips.map(c => `${c.code} ${workdaysShort(c.total)}`).join(' · ')}
                        </span>
                      )}
                    </td>
                    <td className="max-w-64 text-xs">{item.source || '—'}</td>
                    {canEdit && (
                      <td className="text-right">
                        <button
                          type="button"
                          className="rounded-md p-1 text-slate-500 hover:bg-danger-soft hover:text-danger disabled:opacity-50"
                          aria-label={`Tirar ${item.name} de ${activity.name}`}
                          disabled={busy}
                          onClick={() => save(recipeWithout(ids, item.id), `${item.name} saiu de ${activity.name}.`)}
                        >
                          <X size={15} aria-hidden />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-4 text-sm text-slate-600">Nenhum insumo ligado: esta atividade não gera contratação.</p>
      )}
      {canEdit && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select
            className="field w-auto min-w-0 max-w-full py-1.5 text-sm"
            aria-label={`Insumo para ligar a ${activity.name}`}
            value={choice}
            disabled={busy || !options.length}
            onChange={e => setChoice(e.target.value)}
          >
            <option value="">{options.length ? 'Ligar insumo…' : 'Todos os insumos ativos já estão ligados'}</option>
            {options.map(group => (
              <optgroup key={group.kind} label={SUPPLY_KIND_LABELS[group.kind]}>
                {group.items.map(item => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {workdaysShort(itemTotal(item))}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <button
            type="button"
            className="button px-3 py-1.5 text-sm"
            disabled={busy || !choice}
            onClick={() => save(recipeWith(ids, choice), `${nameOf(choice)} ligado a ${activity.name}.`)}
          >
            <Plus size={15} aria-hidden />
            {busy ? 'Gravando…' : 'Ligar'}
          </button>
        </div>
      )}
      {error && (
        <p className="mt-2 text-xs font-medium text-danger" role="alert">
          {error}
        </p>
      )}
      <p className="mt-3 text-xs text-slate-500">Numa obra só: “Exceção nesta obra”, no painel do bloco da Linha de Balanço.</p>
    </div>
  );
}

function RecipePanel({ data }: { data: SupplyCatalogData }) {
  const { catalog, works } = data;
  const [selectedId, setSelectedId] = useState<string>();
  const [query, setQuery] = useState('');
  const groups = useMemo(
    () => filterStageGroups(activitiesByStage(catalog.activities, { activeOnly: true }), query),
    [catalog.activities, query],
  );
  const activity = pickActivity(catalog.activities, selectedId);
  const schedule = useScheduleWorks(works, true);
  return (
    <div data-tour="config-suprimentos-receita" className="panel relative p-5">
      <h3 className="flex items-center gap-2 text-sm font-bold text-slate-800">
        <ListTree size={16} className="text-primary" aria-hidden />
        Insumos por atividade
      </h3>
      <p className="mt-1 max-w-4xl text-sm text-slate-500">
        Vale para todas as obras. Cada obra que tem a atividade na Linha de Balanço ganha a contratação de cada insumo ligado, com a
        necessidade no primeiro bloco.
      </p>
      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
        <div className="min-w-0 rounded-xl border border-slate-200">
          <div className="border-b border-slate-100 p-2">
            <input
              type="search"
              className="field py-1.5"
              placeholder="Procurar atividade"
              aria-label="Procurar atividade padrão pela sigla ou pelo nome"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </div>
          <div role="group" aria-label="Atividades padrão" className="max-h-80 overflow-y-auto p-1.5 custom-scrollbar lg:max-h-[560px]">
            {groups.length === 0 && <p className="p-2 text-sm text-slate-500">Nenhuma atividade encontrada.</p>}
            {groups.map(group => (
              <div key={group.stage}>
                <h4 className="px-2 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">{group.stage}</h4>
                <ul>
                  {group.activities.map(a => {
                    const count = activeRecipeCount(catalog, a.id);
                    const current = a.id === activity?.id;
                    return (
                      <li key={a.id}>
                        <button
                          type="button"
                          aria-current={current ? 'true' : undefined}
                          onClick={() => setSelectedId(a.id)}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-colors ${
                            current ? 'bg-primary-soft font-semibold text-primary-ink' : 'text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <span className="min-w-0">
                            {a.code && <span className="mr-1 text-[11px] font-bold text-primary-ink">{a.code}</span>}
                            {a.name}
                          </span>
                          <span className={`shrink-0 text-[11px] font-semibold text-slate-500 ${count ? '' : 'italic font-normal'}`}>
                            {recipeCountLabel(count)}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </div>
        <div className="min-w-0 rounded-xl border border-slate-200 p-4">
          {activity ? (
            <RecipeDetail key={activity.id} activityId={activity.id} data={data} schedule={schedule} />
          ) : (
            <p className="text-sm text-slate-600">Nenhuma atividade padrão ativa. Cadastre as atividades em Macrofluxo padrão, abaixo.</p>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── A seção ────────────────────────────────────────────────────────────────────────

/** A seção inteira. `fallback` é o que fica no lugar quando a rota nega (nas Configurações do não-admin, o aviso
 * "Acesso restrito"); `quiet` não desenha o esqueleto enquanto a rota não responde. */
export function SupplySettings({ fallback, quiet = false }: { fallback?: ReactNode; quiet?: boolean }) {
  const state = useSupplyCatalog();
  if (state.status === 'hidden') return <>{fallback ?? null}</>;
  if (state.status === 'loading')
    return quiet ? null : (
      <SectionSkeleton id="suprimentos" title="Suprimentos" icon={<Package size={16} className="text-primary" aria-hidden />} />
    );
  return (
    <section id="suprimentos" aria-labelledby="suprimentos-title" className="relative scroll-mt-24">
      <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
        <h2 id="suprimentos-title" className="flex items-center gap-2 text-sm font-bold text-slate-800">
          <Package size={16} className="text-primary" aria-hidden />
          Suprimentos
        </h2>
        <HelpNote title="Como funciona: suprimentos" compact>
          <p>
            <strong>Insumos e lead times.</strong> Cadastro único, para todas as obras. Antecedência total = fluxo interno (Padrão, Crítico
            ou os dias de cada etapa) + dias do fornecedor depois da assinatura, contados em dias úteis no calendário de cada obra. Enquanto
            o fornecedor não confirma o prazo, a linha mostra &quot;a confirmar&quot;.
          </p>
          <p>
            <strong>Por obra.</strong> Um insumo pode ter prazo de fornecedor próprio numa obra (&quot;+ obra&quot;); o chip mostra a
            antecedência total ali. Tirar o chip volta ao prazo geral.
          </p>
          <p>
            <strong>Insumos por atividade.</strong> Cada atividade padrão leva os seus insumos. A contratação nasce em toda obra que tem a
            atividade na Linha de Balanço, com a necessidade no início do primeiro bloco. Para acrescentar ou tirar um insumo numa obra só,
            use &quot;Exceção nesta obra&quot; no painel do bloco da Linha de Balanço.
          </p>
          <p>Edita quem tem o módulo Suprimentos. Cada mudança fica no histórico, embaixo da tabela de insumos.</p>
        </HelpNote>
      </div>
      <p className="mb-4 text-sm text-slate-500">
        Insumos, lead times e o que cada atividade padrão leva. O cronograma fica no Dashboard geral, aba{' '}
        <Link className="text-link" href="/dashboard/suprimentos">
          Suprimentos
        </Link>
        .
      </p>
      <CatalogNotice state={state} />
      {state.status === 'ready' && (
        <div className="space-y-4">
          <ItemsPanel data={state.data} />
          <RecipePanel data={state.data} />
        </div>
      )}
    </section>
  );
}
