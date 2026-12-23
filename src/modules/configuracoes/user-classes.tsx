'use client';
import { useMemo, useState } from 'react';
import { Check, Copy, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { useToast } from '@/modules/layout/toast';
import { useConfirm } from '@/modules/layout/confirm';
import { Callout } from '@/modules/planejamento/ui';
import { SUPPORT, WORK_TABS } from '@/modules/layout/work-nav';
import { MODULES, type ModuleInfo } from '@/application/module-access';
import { SAFETY_RESOLVE_PERMISSION } from '@/domain/safety';
import {
  CLASS_DESCRIPTION_MAX,
  CLASS_MODULES,
  CLASS_NAME_MAX,
  effectiveModules,
  normalizeClassModules,
  type UserClass,
} from '@/application/user-classes';
import type { User } from '@/domain/entities';
import type { UserClassesState } from './use-user-classes';

/** Matriz das classes de usuário (20/12/2026, regras 1, 8, 9 e 16 do modelo aprovado): cada coluna é uma classe,
 * cada linha um módulo do menu (ou uma permissão dentro dele). O clique só marca a alteração; nada grava até
 * "Salvar alterações", e a barra de baixo diz antes quem ganha e quem perde, descontando quem mantém o módulo por
 * outra classe. Gravada, a alteração vale na hora para quem tem a classe (a rota recalcula `module_access`). */

/** Linhas na ordem do menu: as abas da obra (1.1 … 4.2), a permissão "Concluir apontamentos" logo depois do 4.1, as
 * telas de apoio e, no fim, o que não é tela da obra (Suprimentos, aba do Dashboard geral). */
interface Row {
  module: ModuleInfo;
  number?: string;
  hint: string;
}
const ROW_HINTS: Record<string, string> = {
  vagoes: 'Abre pelo botão no 1.1',
  [SAFETY_RESOLVE_PERMISSION]: 'Permissão dentro do 4.1, sem ser TST',
  compras: 'Aba do Dashboard geral',
};
function buildRows(): Row[] {
  const tabs = WORK_TABS as readonly { section: string; number: string; hint: string; menu?: boolean }[];
  const order = [...tabs.map(t => t.section), ...SUPPORT.map(s => s.section)];
  const place = (section: string) => {
    if (section === SAFETY_RESOLVE_PERMISSION) return order.indexOf('seguranca') + 0.5;
    const index = order.indexOf(section);
    return index < 0 ? order.length + CLASS_MODULES.findIndex(m => m.section === section) : index;
  };
  return [...CLASS_MODULES]
    .sort((a, b) => place(a.section) - place(b.section))
    .map(module => {
      const tab = tabs.find(t => t.section === module.section);
      const support = SUPPORT.some(s => s.section === module.section);
      return {
        module,
        number: tab && tab.menu !== false ? tab.number : undefined,
        hint: ROW_HINTS[module.section] ?? (support ? `Apoio · ${module.hint}` : (tab?.hint ?? module.hint)),
      };
    });
}

const ROWS = buildRows();

const people = (n: number) => (n === 1 ? '1 pessoa' : `${n} pessoas`);
const rowName = (rows: Row[], section: string) => {
  const row = rows.find(r => r.module.section === section);
  const label = row?.module.label ?? MODULES.find(m => m.section === section)?.label ?? section;
  return row?.number ? `${row.number} ${label}` : label;
};
const listPt = (items: string[]) =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`;
const membersOf = (users: readonly User[], classId: string) =>
  users.filter(u => u.role !== 'admin' && (u.classIds ?? []).includes(classId));
/** Classe que só leva permissões de dentro de um módulo e se soma a outra, como "Concluir apontamentos" (regra 3). */
const PERMISSIONS = new Set(MODULES.filter(m => m.permission).map(m => m.section));
const complementary = (c: UserClass) => {
  const modules = normalizeClassModules(c.modules);
  return modules.length > 0 && modules.every(s => PERMISSIONS.has(s));
};

type Draft = ReadonlyMap<string, readonly string[]>;

/** Impacto de todas as alterações pendentes juntas: por módulo, quem ganha, quem perde e quantos dos membros das
 * classes que perderam o módulo o mantêm por outra classe. */
function draftImpact(draft: Draft, classes: readonly UserClass[], users: readonly User[]) {
  const edited = classes.map(c => (draft.has(c.id) ? { ...c, modules: [...draft.get(c.id)!] } : c));
  const gains = new Map<string, number>();
  const losses = new Map<string, number>();
  const keeps = new Map<string, number>();
  let touched = 0;
  for (const user of users) {
    const ids = user.classIds ?? [];
    if (user.role === 'admin' || !ids.some(id => draft.has(id))) continue;
    touched++;
    const was = new Set(effectiveModules(ids, classes, user.modules ?? []));
    const will = new Set(effectiveModules(ids, edited, user.modules ?? []));
    for (const s of will) if (!was.has(s)) gains.set(s, (gains.get(s) ?? 0) + 1);
    for (const s of was) if (!will.has(s)) losses.set(s, (losses.get(s) ?? 0) + 1);
    // Quem perdeu a marca numa classe dele e continua com o módulo (por outra classe).
    for (const id of ids) {
      const before = classes.find(c => c.id === id)?.modules ?? [];
      const after = draft.get(id);
      if (!after) continue;
      for (const s of before) if (!after.includes(s) && will.has(s)) keeps.set(s, (keeps.get(s) ?? 0) + 1);
    }
  }
  return { gains, losses, keeps, touched };
}

/** Uma célula: marcada, desmarcada ou com alteração pendente (âmbar, tracejada quando é retirada). O estado vai no
 * `aria-pressed` e no título, não só na cor. */
function ClassCell({
  saved,
  on,
  label,
  title,
  disabled,
  onClick,
}: {
  saved: boolean;
  on: boolean;
  label: string;
  title: string;
  disabled: boolean;
  onClick: () => void;
}) {
  const pending = saved !== on;
  const look = pending
    ? on
      ? 'border-amber-600 bg-amber-50 text-amber-700'
      : 'border-2 border-dashed border-amber-600 bg-amber-50 text-amber-700 [&>svg]:opacity-70'
    : on
      ? 'border-primary bg-primary text-white hover:bg-primary-strong'
      : 'border-slate-300 bg-white text-transparent hover:border-primary hover:bg-primary-soft hover:text-primary/50';
  return (
    <button
      type="button"
      data-tour="config-classes-cell"
      aria-pressed={on}
      aria-label={label}
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`relative mx-auto flex size-8 items-center justify-center rounded-lg border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-default disabled:opacity-60 ${look}`}
    >
      <Check size={16} strokeWidth={3} aria-hidden />
      {pending && !on && <span aria-hidden className="absolute inset-x-1.5 top-1/2 h-0.5 -translate-y-1/2 bg-amber-700" />}
    </button>
  );
}

type Editor = { mode: 'create'; copyFrom: string } | { mode: 'edit'; classId: string };

/** Criar (em branco ou copiando outra classe), renomear, mudar a descrição, duplicar e excluir (regras 9 e 16). */
function ClassEditor({
  editor,
  state,
  users,
  onClose,
  onDuplicate,
}: {
  editor: Editor;
  state: UserClassesState;
  users: readonly User[];
  onClose: () => void;
  onDuplicate: (classId: string) => void;
}) {
  const { toast } = useToast();
  const confirm = useConfirm();
  const current = editor.mode === 'edit' ? state.classes.find(c => c.id === editor.classId) : undefined;
  const source = editor.mode === 'create' ? state.classes.find(c => c.id === editor.copyFrom) : undefined;
  const [name, setName] = useState(current?.name ?? (source ? `Cópia de ${source.name}`.slice(0, CLASS_NAME_MAX) : ''));
  const [description, setDescription] = useState(current?.description ?? source?.description ?? '');
  const [copyFrom, setCopyFrom] = useState(editor.mode === 'create' ? editor.copyFrom : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const members = current ? membersOf(users, current.id).length : 0;

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      if (current) {
        await state.run({ action: 'update', classId: current.id, name, description });
        toast({ title: `Classe "${name.trim()}" salva.`, tone: 'success' });
      } else {
        await state.run({ action: 'create', name, description, ...(copyFrom ? { copyFrom } : {}) });
        toast({
          title: `Classe "${name.trim()}" criada.`,
          description: copyFrom ? 'Com os mesmos módulos da classe copiada; ajuste na matriz.' : 'Marque na matriz o que ela acessa.',
          tone: 'success',
        });
      }
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível salvar.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!current) return;
    const ok = await confirm({
      title: `Excluir a classe "${current.name}"?`,
      description: 'Ninguém tem esta classe. A exclusão não tem volta; para usar de novo, crie outra.',
      confirmLabel: 'Excluir classe',
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    setError('');
    try {
      await state.run({ action: 'delete', classId: current.id });
      toast({ title: `Classe "${current.name}" excluída.`, tone: 'success' });
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível excluir.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="space-y-3 border-b border-primary-ring bg-primary-soft px-4 py-3"
      onSubmit={event => {
        event.preventDefault();
        void save();
      }}
    >
      <p className="text-sm font-semibold text-slate-800">{current ? `Classe "${current.name}"` : 'Nova classe'}</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block text-xs font-semibold text-slate-600">
          Nome
          <input
            className="field mt-1 block w-64"
            value={name}
            maxLength={CLASS_NAME_MAX}
            required
            autoFocus
            onChange={e => setName(e.target.value)}
          />
        </label>
        <label className="block min-w-72 flex-1 text-xs font-semibold text-slate-600">
          Descrição (opcional)
          <input
            className="field mt-1 block w-full"
            value={description}
            maxLength={CLASS_DESCRIPTION_MAX}
            placeholder="Para quem é a classe"
            onChange={e => setDescription(e.target.value)}
          />
        </label>
        {editor.mode === 'create' && (
          <label className="block text-xs font-semibold text-slate-600">
            Começar com
            <select className="field mt-1 block w-60" value={copyFrom} onChange={e => setCopyFrom(e.target.value)}>
              <option value="">Nenhum módulo marcado</option>
              {state.classes.map(c => (
                <option key={c.id} value={c.id}>
                  Os módulos de {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {error && (
        <Callout tone="danger" role="alert">
          {error}
        </Callout>
      )}
      {current && members > 0 && (
        <p className="text-xs text-slate-600">
          {people(members)} {members === 1 ? 'tem' : 'têm'} esta classe. Para excluí-la, troque a classe delas na grade &quot;Usuários e
          acessos&quot; abaixo (visão Classes, filtro Classe).
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="button px-3 py-1.5 text-xs" disabled={busy || !name.trim()}>
          <Check size={14} aria-hidden />
          {current ? 'Salvar' : 'Criar classe'}
        </button>
        <button type="button" className="button-ghost px-3 py-1.5 text-xs" disabled={busy} onClick={onClose}>
          <X size={14} aria-hidden />
          Cancelar
        </button>
        {current && (
          <>
            <button type="button" className="button-secondary px-3 py-1.5 text-xs" disabled={busy} onClick={() => onDuplicate(current.id)}>
              <Copy size={14} aria-hidden />
              Duplicar
            </button>
            <button
              type="button"
              className="button-danger px-3 py-1.5 text-xs"
              disabled={busy || members > 0}
              title={members > 0 ? 'Só se exclui a classe que ninguém tem.' : undefined}
              onClick={() => void remove()}
            >
              <Trash2 size={14} aria-hidden />
              Excluir
            </button>
          </>
        )}
      </div>
    </form>
  );
}

export function UserClassesPanel({ state, users }: { state: UserClassesState; users: readonly User[] }) {
  const { toast } = useToast();
  const rows = ROWS;
  const [draft, setDraft] = useState<Draft>(() => new Map());
  const [editor, setEditor] = useState<Editor | null>(null);
  const [saving, setSaving] = useState(false);
  const { classes } = state;

  // Classe excluída por outra aba ou pessoa: a alteração pendente dela some.
  const pending = useMemo(() => {
    const next = new Map<string, readonly string[]>();
    for (const [id, modules] of draft) if (classes.some(c => c.id === id)) next.set(id, modules);
    return next as Draft;
  }, [draft, classes]);
  const impact = useMemo(() => draftImpact(pending, classes, users), [pending, classes, users]);

  if (state.unavailable)
    return (
      <div data-tour="config-classes" className="panel p-4">
        <Callout tone="warning">
          As classes de usuário dependem da migração 0083, ainda não aplicada neste banco. Até lá a grade abaixo mostra o acesso de cada
          pessoa como estava (acesso anterior) e só os avisos por e-mail se marcam por pessoa.
        </Callout>
      </div>
    );
  if (state.loading)
    return (
      <div data-tour="config-classes" className="panel p-4 text-sm text-slate-500">
        Carregando as classes…
      </div>
    );

  const savedModules = (c: UserClass) => normalizeClassModules(c.modules);
  const draftModules = (c: UserClass) => pending.get(c.id) ?? savedModules(c);

  const toggle = (c: UserClass, section: string) => {
    const saved = savedModules(c);
    const current = new Set(draftModules(c));
    if (current.has(section)) current.delete(section);
    else current.add(section);
    const next = CLASS_MODULES.map(m => m.section).filter(s => current.has(s));
    setDraft(old => {
      const map = new Map(old);
      if (next.join() === saved.join()) map.delete(c.id);
      else map.set(c.id, next);
      return map;
    });
  };

  const save = async () => {
    setSaving(true);
    let affected = 0;
    const done: string[] = [];
    try {
      for (const [classId, modules] of pending) {
        const result = await state.run({ action: 'update', classId, modules: [...modules] });
        affected += result.affected ?? 0;
        done.push(classId);
      }
      setDraft(new Map());
      toast({
        title: done.length === 1 ? 'Classe salva.' : `${done.length} classes salvas.`,
        description: affected ? `Vale na hora para ${people(affected)}.` : 'Ninguém mudou de acesso.',
        tone: 'success',
      });
    } catch (cause) {
      // O que já gravou sai do rascunho; o resto fica para tentar de novo.
      setDraft(old => {
        const map = new Map(old);
        for (const id of done) map.delete(id);
        return map;
      });
      toast({ title: 'Não foi possível salvar.', description: cause instanceof Error ? cause.message : undefined, tone: 'danger' });
    } finally {
      setSaving(false);
    }
  };

  // Texto da barra de alterações (regra 8).
  const changes = [...pending].map(([id, modules]) => {
    const c = classes.find(k => k.id === id)!;
    const saved = savedModules(c);
    const added = modules.filter(s => !saved.includes(s)).map(s => rowName(rows, s));
    const removed = saved.filter(s => !modules.includes(s)).map(s => rowName(rows, s));
    const parts = [added.length ? `marcar ${listPt(added)}` : '', removed.length ? `retirar ${listPt(removed)}` : ''].filter(Boolean);
    return { name: c.name, text: parts.join('; '), count: added.length + removed.length };
  });
  const changeCount = changes.reduce((sum, c) => sum + c.count, 0);
  const effects = [
    ...[...impact.losses].map(([s, n]) => `${people(n)} ${n === 1 ? 'perde' : 'perdem'} o ${rowName(rows, s)}`),
    ...[...impact.gains].map(([s, n]) => `${people(n)} ${n === 1 ? 'ganha' : 'ganham'} o ${rowName(rows, s)}`),
  ];
  const kept = [...impact.keeps].map(([s, n]) => `${people(n)} ${n === 1 ? 'mantém' : 'mantêm'} o ${rowName(rows, s)} por outra classe`);

  return (
    <div data-tour="config-classes" className="panel overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <p className="max-w-3xl text-xs text-slate-600">
          <span className="font-semibold text-slate-800">{classes.length === 1 ? '1 classe' : `${classes.length} classes`}.</span> Cada
          coluna é uma classe; cada linha, um módulo do menu. Marque o que a classe acessa. Quem tem a classe recebe tudo o que está marcado
          nela; quem tem duas classes recebe a soma. Dashboard da obra e Configurações da obra continuam abertos a todos e não entram aqui.
        </p>
        <div className="flex flex-wrap gap-2">
          {state.error && (
            <button type="button" className="button-ghost px-3 py-1.5 text-xs" onClick={() => void state.reload()}>
              <RefreshCw size={14} aria-hidden />
              Ler de novo
            </button>
          )}
          <button
            type="button"
            data-tour="config-classes-new"
            className="button px-3 py-1.5 text-xs"
            onClick={() => setEditor({ mode: 'create', copyFrom: '' })}
          >
            <Plus size={14} aria-hidden />
            Nova classe
          </button>
        </div>
      </div>

      {state.error && (
        <div className="px-4 pt-3">
          <Callout tone="danger" role="alert">
            {state.error}
          </Callout>
        </div>
      )}

      {editor && (
        <ClassEditor
          key={editor.mode === 'edit' ? `edit-${editor.classId}` : `create-${editor.copyFrom}`}
          editor={editor}
          state={state}
          users={users}
          onClose={() => setEditor(null)}
          onDuplicate={classId => setEditor({ mode: 'create', copyFrom: classId })}
        />
      )}

      {classes.length === 0 ? (
        <p className="px-4 py-6 text-sm text-slate-500">
          Nenhuma classe cadastrada. Crie a primeira em &quot;Nova classe&quot; e marque o que ela acessa.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-separate border-spacing-0 text-sm">
            <caption className="sr-only">Módulos de cada classe de usuário</caption>
            <thead>
              <tr>
                <th
                  scope="col"
                  className="sticky left-0 z-10 border-b border-primary-ring bg-primary-soft px-3 py-2 text-left text-xs font-semibold text-brand-800"
                >
                  Módulo
                </th>
                {classes.map(c => {
                  const n = membersOf(users, c.id).length;
                  return (
                    <th
                      key={c.id}
                      scope="col"
                      className="border-b border-primary-ring bg-primary-soft px-2 py-2 align-bottom text-xs font-semibold text-brand-800"
                    >
                      <button
                        type="button"
                        className="group mx-auto flex max-w-32 flex-col items-center gap-0.5 rounded px-1 text-center hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"
                        title={`${c.name}${c.description ? `: ${c.description}` : ''}. Clique para renomear, mudar a descrição, duplicar ou excluir.`}
                        onClick={() => setEditor({ mode: 'edit', classId: c.id })}
                      >
                        <span className="flex items-center gap-1">
                          {c.name}
                          <Pencil size={11} aria-hidden className="opacity-0 group-hover:opacity-70" />
                        </span>
                        <span className="font-normal text-slate-500">
                          {people(n)}
                          {complementary(c) ? ' · complementar' : ''}
                        </span>
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.module.section} className="hover:bg-primary-soft/60">
                  <th scope="row" className="sticky left-0 z-10 border-b border-slate-100 bg-white px-3 py-1.5 text-left font-normal">
                    <span className="block text-sm font-semibold text-slate-800">
                      {row.number && <span className="mr-1 text-xs font-semibold text-primary">{row.number}</span>}
                      {row.module.label}
                    </span>
                    <span className="block text-xs text-slate-500">{row.hint}</span>
                  </th>
                  {classes.map(c => {
                    const saved = savedModules(c).includes(row.module.section);
                    const on = draftModules(c).includes(row.module.section);
                    const what = `${row.module.label} na classe ${c.name}`;
                    return (
                      <td key={c.id} className="border-b border-slate-100 px-2 py-1.5 text-center">
                        <ClassCell
                          saved={saved}
                          on={on}
                          disabled={saving}
                          label={what}
                          title={
                            saved === on
                              ? `${what}: ${on ? 'a classe acessa. Clique para retirar.' : 'não acessa. Clique para marcar.'}`
                              : `${what}: alteração ainda não salva (${on ? 'marcar' : 'retirar'}). Clique de novo para desfazer.`
                          }
                          onClick={() => toggle(c, row.module.section)}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" className="sticky left-0 z-10 bg-slate-50 px-3 py-2 text-left text-xs font-semibold text-slate-600">
                  Módulos na classe
                </th>
                {classes.map(c => {
                  const before = savedModules(c).length;
                  const after = draftModules(c).length;
                  return (
                    <td key={c.id} className="bg-slate-50 px-2 py-2 text-center text-xs text-slate-600">
                      {pending.has(c.id) ? (
                        <span className="font-semibold text-amber-700">
                          {before} → {after}
                        </span>
                      ) : (
                        before
                      )}
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {pending.size > 0 && (
        <div
          data-tour="config-classes-save"
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 border-t border-amber-200 bg-amber-50 px-4 py-3"
        >
          <div className="text-xs text-amber-900">
            <p className="font-semibold">
              {changeCount === 1 ? '1 alteração não salva' : `${changeCount} alterações não salvas`} em{' '}
              {changes.map((c, i) => (
                <span key={c.name}>
                  {i > 0 && (i === changes.length - 1 ? ' e ' : ', ')}
                  {c.name}: {c.text}
                </span>
              ))}
              .
            </p>
            <p className="mt-0.5">
              {impact.touched === 0
                ? 'Ninguém tem estas classes: ao salvar, nenhum acesso muda.'
                : effects.length
                  ? `Ao salvar, ${listPt(effects)}${kept.length ? `; ${listPt(kept)}` : impact.losses.size ? '; nenhuma o mantém por outra classe' : ''}. Vale na hora para elas.`
                  : `Ao salvar, ninguém ganha nem perde módulo${kept.length ? ` (${listPt(kept)})` : ''}.`}
            </p>
          </div>
          <div className="flex gap-2">
            <button type="button" className="button-ghost px-3 py-1.5 text-xs" disabled={saving} onClick={() => setDraft(new Map())}>
              Descartar
            </button>
            <button type="button" className="button px-3 py-1.5 text-xs" disabled={saving} onClick={() => void save()}>
              <Check size={14} aria-hidden />
              {saving ? 'Salvando…' : 'Salvar alterações'}
            </button>
          </div>
        </div>
      )}

      {classes.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-slate-100 px-4 py-2 text-xs text-slate-500">
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="flex size-4 items-center justify-center rounded bg-primary text-white">
              <Check size={10} strokeWidth={3} />
            </span>
            a classe acessa
          </span>
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="size-4 rounded border border-slate-300 bg-white" />
            não acessa (clique para marcar)
          </span>
          <span className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="flex size-4 items-center justify-center rounded border border-amber-600 bg-amber-50 text-amber-700"
            >
              <Check size={10} strokeWidth={3} />
            </span>
            alteração ainda não salva
          </span>
          <span>Clique no nome da classe para renomear, mudar a descrição, duplicar ou excluir.</span>
        </div>
      )}
    </div>
  );
}
