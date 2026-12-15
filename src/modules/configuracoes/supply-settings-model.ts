import {
  INTERNAL_PROFILES,
  INTERNAL_STEPS,
  INTERNAL_STEP_LABELS,
  internalDays,
  internalProfileOf,
  normalizeOverrideCommand,
  normalizeSupplyItemInput,
  type InternalProfile,
  type InternalStep,
  type StepDays,
  type SupplyCatalog,
  type SupplyItem,
  type SupplyItemInput,
  type SupplyItemOverride,
  type SupplyKind,
  type SupplyOverrideCommand,
} from '@/domain/supply';
import { byActivityOrder } from './standard-activities-model';

/** Parte pura de Configurações › Suprimentos (cronograma de suprimentos, 15/12/2026, Telas 2 e 3 do modelo aprovado e
 * regras 5 a 7 de `src/domain/supply.ts`): a tabela de insumos e lead times, o formulário de um insumo, o lead time
 * por obra e os insumos de cada atividade. Sem rede nem tela (coberta por tests/supply-settings.test.ts); a tela é
 * `supply-settings.tsx`. */

/** Ordem dos grupos da tabela (modelo): equipamento, material, mão de obra. */
export const KIND_ORDER: readonly SupplyKind[] = ['eqp', 'mat', 'mo'];

/** Antecedência total do cadastro geral, em dias úteis. */
export const itemTotal = (item: Pick<SupplyItem, 'stepDays' | 'supplierDays'>) => internalDays(item.stepDays) + item.supplierDays;
export const workdaysShort = (days: number) => `${days} d.u.`;
export const workdaysText = (days: number) => `${days} ${days === 1 ? 'dia útil' : 'dias úteis'}`;

/** A explicação da tabela, montada dos perfis da planilha de 15/12 (muda junto se os dias mudarem). */
export function profilesExplanation(): string {
  const word = (step: InternalStep) => (step === 'eap' ? INTERNAL_STEP_LABELS[step] : INTERNAL_STEP_LABELS[step].toLowerCase());
  const padrao = INTERNAL_PROFILES.padrao.days;
  const critico = INTERNAL_PROFILES.critico.days;
  return (
    'Antecedência total = fluxo interno + fornecedor depois da assinatura, em dias úteis do calendário da obra. ' +
    `Fluxo interno pela planilha de 15/12: ${INTERNAL_PROFILES.padrao.label} = ${INTERNAL_STEPS.map(s => `${word(s)} ${padrao[s]}`).join(' + ')} = ` +
    `${internalDays(padrao)} dias úteis; ${INTERNAL_PROFILES.critico.label} = ${INTERNAL_STEPS.map(s => critico[s]).join(' + ')} = ${internalDays(critico)}.`
  );
}

/** "Padrão · 43", "Crítico · 64", "Personalizado · 50". */
export function profileLabel(profile: InternalProfile, days?: number): string {
  if (profile === 'personalizado') return days === undefined ? 'Personalizado' : `Personalizado · ${days}`;
  return `${INTERNAL_PROFILES[profile].label} · ${internalDays(INTERNAL_PROFILES[profile].days)}`;
}

/** "EAP 15 + 1ª alçada 5 + Cotação 15 + 2ª alçada 3 + Contrato 5". */
export const stepsBreakdown = (days: StepDays) => INTERNAL_STEPS.map(s => `${INTERNAL_STEP_LABELS[s]} ${days[s]}`).join(' + ');

/** Os insumos por tipo, na ordem EQP, MAT, MO; dentro do grupo, da maior antecedência para a menor. */
export function groupItemsByKind(items: readonly SupplyItem[]): { kind: SupplyKind; items: SupplyItem[] }[] {
  return KIND_ORDER.map(kind => ({
    kind,
    items: items.filter(i => i.kind === kind).sort((a, b) => itemTotal(b) - itemTotal(a) || a.name.localeCompare(b.name, 'pt-BR')),
  })).filter(g => g.items.length);
}

// ─── Formulário de um insumo ─────────────────────────────────────────────────────

/** O que a linha guarda: os números em texto até gravar (campo vazio não é zero). */
export interface ItemForm {
  name: string;
  kind: SupplyKind;
  /** O perfil escolhido na lista; "personalizado" abre os dias de cada etapa. */
  profile: InternalProfile;
  steps: Record<InternalStep, string>;
  supplierDays: string;
  supplierConfirmed: boolean;
  source: string;
  active: boolean;
}
const stepsText = (days: StepDays) => Object.fromEntries(INTERNAL_STEPS.map(s => [s, String(days[s])])) as Record<InternalStep, string>;
export const EMPTY_ITEM_FORM: ItemForm = {
  name: '',
  kind: 'mat',
  profile: 'padrao',
  steps: stepsText(INTERNAL_PROFILES.padrao.days),
  supplierDays: '',
  supplierConfirmed: false,
  source: '',
  active: true,
};
export const itemFormOf = (item: SupplyItem): ItemForm => ({
  name: item.name,
  kind: item.kind,
  profile: internalProfileOf(item.stepDays),
  steps: stepsText(item.stepDays),
  supplierDays: String(item.supplierDays),
  supplierConfirmed: item.supplierConfirmed,
  source: item.source,
  active: item.active,
});

/** Número inteiro digitado; o resto (vazio, letras, decimal) vira NaN e cai na mensagem da etapa. */
const toDays = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : Number.NaN);
export const formStepDays = (form: Pick<ItemForm, 'steps'>): StepDays =>
  Object.fromEntries(INTERNAL_STEPS.map(s => [s, toDays(form.steps[s])])) as StepDays;
/** Fluxo interno do formulário; `undefined` enquanto alguma etapa está inválida. */
export function formInternalDays(form: Pick<ItemForm, 'steps'>): number | undefined {
  const days = internalDays(formStepDays(form));
  return Number.isFinite(days) ? days : undefined;
}
/** Antecedência total do formulário, ao vivo; `undefined` enquanto algum número está inválido. */
export function formTotal(form: Pick<ItemForm, 'steps' | 'supplierDays'>): number | undefined {
  const internal = formInternalDays(form);
  const supplier = toDays(form.supplierDays);
  return internal === undefined || !Number.isFinite(supplier) ? undefined : internal + supplier;
}

/** Escolher Padrão ou Crítico preenche as cinco etapas; Personalizado mantém os dias que estão. */
export function withProfile(form: ItemForm, profile: InternalProfile): ItemForm {
  if (profile === 'personalizado') return { ...form, profile };
  return { ...form, profile, steps: stepsText(INTERNAL_PROFILES[profile].days) };
}
/** Mudar uma etapa: a lista acompanha (dias iguais aos de um perfil voltam a ser aquele perfil). */
export function withStep(form: ItemForm, step: InternalStep, value: string): ItemForm {
  const steps = { ...form.steps, [step]: value };
  const days = formStepDays({ steps });
  const valid = INTERNAL_STEPS.every(s => Number.isFinite(days[s]));
  return { ...form, steps, profile: valid ? internalProfileOf(days) : 'personalizado' };
}

/** Confere o formulário com a MESMA regra da rota (`normalizeSupplyItemInput`) e a mensagem pronta para a tela. */
export function parseItemForm(form: ItemForm): { ok: true; input: SupplyItemInput } | { ok: false; message: string } {
  try {
    return {
      ok: true,
      input: normalizeSupplyItemInput({
        name: form.name,
        kind: form.kind,
        stepDays: formStepDays(form),
        supplierDays: toDays(form.supplierDays),
        supplierConfirmed: form.supplierConfirmed,
        source: form.source,
        active: form.active,
      }),
    };
  } catch (cause) {
    return { ok: false, message: cause instanceof Error ? cause.message : 'Insumo inválido.' };
  }
}

/** A linha tem mudança a gravar (o perfil não conta sozinho: o que vale são os dias). */
export function isItemDirty(form: ItemForm, item: SupplyItem): boolean {
  const base = itemFormOf(item);
  return (
    form.name !== base.name ||
    form.kind !== base.kind ||
    INTERNAL_STEPS.some(s => form.steps[s].trim() !== base.steps[s]) ||
    form.supplierDays.trim() !== base.supplierDays ||
    form.supplierConfirmed !== base.supplierConfirmed ||
    form.source !== base.source ||
    form.active !== base.active
  );
}

// ─── Lead time por obra (regra 6) ─────────────────────────────────────────────────

export interface WorkRef {
  workId: string;
  code: string;
  name: string;
}
export interface OverrideChip extends WorkRef {
  supplierDays: number;
  /** Antecedência total na obra: o fluxo interno do insumo + o fornecedor da obra. */
  total: number;
  source: string;
}

/** Os lead times próprios de um insumo, como chips "TAU 171 d.u.", pela sigla da obra. Obra que a pessoa não vê
 * aparece pelo id. */
export function itemOverrides(item: SupplyItem, overrides: readonly SupplyItemOverride[], works: readonly WorkRef[]): OverrideChip[] {
  const byId = new Map(works.map(w => [w.workId, w]));
  const internal = internalDays(item.stepDays);
  return overrides
    .filter(o => o.itemId === item.id)
    .map(o => {
      const work = byId.get(o.workId);
      return {
        workId: o.workId,
        code: work?.code ?? o.workId,
        name: work?.name ?? o.workId,
        supplierDays: o.supplierDays,
        total: internal + o.supplierDays,
        source: o.source,
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code, 'pt-BR'));
}

/** Obras que ainda não têm lead time próprio para o insumo (as opções do "+ obra"). */
export const worksWithoutOverride = (itemId: string, overrides: readonly SupplyItemOverride[], works: readonly WorkRef[]) =>
  works
    .filter(w => !overrides.some(o => o.itemId === itemId && o.workId === w.workId))
    .sort((a, b) => a.code.localeCompare(b.code, 'pt-BR'));

export interface OverrideForm {
  workId: string;
  supplierDays: string;
  source: string;
}
/** Confere o lead time da obra com a regra da rota. Apagar não passa por aqui (`supplierDays: null`). */
export function parseOverrideForm(
  itemId: string,
  form: OverrideForm,
): { ok: true; command: SupplyOverrideCommand } | { ok: false; message: string } {
  if (!form.workId) return { ok: false, message: 'Escolha a obra.' };
  try {
    return {
      ok: true,
      command: normalizeOverrideCommand({ itemId, workId: form.workId, supplierDays: toDays(form.supplierDays), source: form.source }),
    };
  } catch (cause) {
    return { ok: false, message: cause instanceof Error ? cause.message : 'Lead time inválido.' };
  }
}

// ─── Insumos por atividade (regra 7) ──────────────────────────────────────────────

/** Insumo → nomes das atividades padrão ATIVAS que o levam, na ordem do macrofluxo (coluna "Usado em"). */
export function itemUsage(catalog: Pick<SupplyCatalog, 'activities' | 'recipe'>): Map<string, string[]> {
  const activities = new Map(catalog.activities.filter(a => a.active).map(a => [a.id, a]));
  const out = new Map<string, { order: number; name: string }[]>();
  for (const link of catalog.recipe) {
    const activity = activities.get(link.activityId);
    if (!activity) continue;
    const list = out.get(link.itemId) ?? [];
    if (!list.some(x => x.name === activity.name)) list.push({ order: activity.orderIndex, name: activity.name });
    out.set(link.itemId, list);
  }
  return new Map(
    [...out].map(([id, list]) => [id, list.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'pt-BR')).map(x => x.name)]),
  );
}

/** Os ids dos insumos de uma atividade, como estão gravados (a lista inteira vai para a rota a cada mudança). */
export const recipeItemIds = (recipe: SupplyCatalog['recipe'], activityId: string) => [
  ...new Set(recipe.filter(r => r.activityId === activityId).map(r => r.itemId)),
];
export const recipeWith = (itemIds: readonly string[], itemId: string) => [...new Set([...itemIds, itemId])];
export const recipeWithout = (itemIds: readonly string[], itemId: string) => itemIds.filter(id => id !== itemId);

/** Insumos ATIVOS ligados à atividade: o número ao lado de cada uma na lista. */
export function activeRecipeCount(catalog: Pick<SupplyCatalog, 'items' | 'recipe'>, activityId: string): number {
  const active = new Set(catalog.items.filter(i => i.active).map(i => i.id));
  return recipeItemIds(catalog.recipe, activityId).filter(id => active.has(id)).length;
}
export const recipeCountLabel = (n: number) => (n === 0 ? 'nenhum' : n === 1 ? '1 insumo' : `${n} insumos`);

/** Os insumos da atividade (inativos também, marcados na tela), da maior antecedência para a menor. */
export function recipeItemsOf(catalog: Pick<SupplyCatalog, 'items' | 'recipe'>, activityId: string): SupplyItem[] {
  const ids = new Set(recipeItemIds(catalog.recipe, activityId));
  return catalog.items.filter(i => ids.has(i.id)).sort((a, b) => itemTotal(b) - itemTotal(a) || a.name.localeCompare(b.name, 'pt-BR'));
}

/** O "Ligar insumo…": os ativos que a atividade ainda não leva, por tipo (EQP, MAT, MO) e nome. */
export function linkableItems(catalog: Pick<SupplyCatalog, 'items' | 'recipe'>, activityId: string) {
  const linked = new Set(recipeItemIds(catalog.recipe, activityId));
  return KIND_ORDER.map(kind => ({
    kind,
    items: catalog.items
      .filter(i => i.kind === kind && i.active && !linked.has(i.id))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
  })).filter(g => g.items.length);
}

/** A atividade que a tela abre: a escolhida, se ainda está ativa; senão a primeira do macrofluxo. */
export function pickActivity(activities: SupplyCatalog['activities'], selectedId?: string) {
  const active = activities.filter(a => a.active).sort(byActivityOrder);
  return active.find(a => a.id === selectedId) ?? active[0];
}
