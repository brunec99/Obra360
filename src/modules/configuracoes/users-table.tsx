'use client';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Check, CheckCheck, Search, Trash2, X } from 'lucide-react';
import { usePlanning } from '@/modules/planejamento/planning-provider';
import { useToast } from '@/modules/layout/toast';
import { useConfirm } from '@/modules/layout/confirm';
import type { Command } from '@/application/use-cases/commands';
import type { User, Work } from '@/domain/entities';
import { MODULES, accessBatchChange, type ModuleInfo } from '@/application/module-access';
import {
  CLASS_MODULES,
  NOTICE_MODULES,
  classBatchChange,
  classStatus,
  isLastClass,
  legacyModules,
  moduleSources,
  suggestClasses,
  type UserClass,
} from '@/application/user-classes';
import { PRESENCE_NOTICE_PERMISSION } from '@/domain/presence';
import { CHECKLIST_EMBARGO_PERMISSION } from '@/domain/checklist-streak';
import { STOCK_ENTRY_NOTICE_PERMISSION } from '@/domain/stock-entry';
import { SIENGE_UNLINKED_NOTICE_PERMISSION } from '@/domain/sienge-crew-match';
import { Callout } from '@/modules/planejamento/ui';
import type { UserClassesState } from './use-user-classes';
import {
  DEFAULT_USER_SORT,
  EMPTY_USER_FILTER,
  LEGACY_ACCESS,
  NO_CLASS,
  NO_WORK,
  USER_TYPE_LABELS,
  USER_TYPE_ORDER,
  bulkAccessLabel,
  isFiltered,
  listUsers,
  losesLastClass,
  nextUserSort,
  suggestionLabel,
  worksByName,
  type UserFilter,
  type UserSort,
  type UserSortKey,
  type UserType,
  typeToProfile,
  userType,
} from './user-list';

/** Grade de acessos (28/10/2026): uma linha por pessoa e uma coluna por obra. Substituiu os cartões empilhados, um
 * por pessoa com um chip por obra e por módulo, que com dezenas de pessoas viravam centenas de chips sem ordem nem
 * busca. Desde 20/12/2026 (classes de usuário, modelo de 16 regras aprovado) os módulos não se liberam mais pessoa a
 * pessoa: a visão Módulos deu lugar à visão Classes (uma coluna por classe, mais os quatro avisos por e-mail, que
 * ficam por pessoa) e à visão "Acesso final", só de leitura, com o que cada pessoa abre e de qual classe vem. */
type View = 'obras' | 'classes' | 'acesso';
const VIEW_LABELS: Record<View, string> = { obras: 'Obras', classes: 'Classes', acesso: 'Acesso final' };
const OPEN_MODULES = MODULES.filter(m => m.open);

/** Rótulos curtos dos avisos: o cabeçalho da coluna ("Aviso · embargo") e o chip do lote ("Embargo do checklist"). O
 * nome inteiro e a explicação ficam no título. Aviso novo sem rótulo aqui usa o nome do catálogo. */
const NOTICE_SHORT: Record<string, { column: string; chip: string }> = {
  [PRESENCE_NOTICE_PERMISSION]: { column: 'presença', chip: 'Lista de presença' },
  [CHECKLIST_EMBARGO_PERMISSION]: { column: 'embargo', chip: 'Embargo do checklist' },
  [STOCK_ENTRY_NOTICE_PERMISSION]: { column: 'nota', chip: 'Divergência de nota' },
  [SIENGE_UNLINKED_NOTICE_PERMISSION]: { column: 'sem ligação', chip: 'Empresa sem ligação' },
};
const noticeColumn = (m: ModuleInfo) => (NOTICE_SHORT[m.section] ? `Aviso · ${NOTICE_SHORT[m.section].column}` : m.label);
const noticeChip = (m: ModuleInfo) => NOTICE_SHORT[m.section]?.chip ?? m.label;

const modulesCount = (n: number) => (n === 1 ? '1 módulo' : `${n} módulos`);
const sectionLabel = (section: string) => MODULES.find(m => m.section === section)?.label ?? section;

/** Comando de acesso na grade: o provedor projeta a mudança no clique e o servidor confirma por trás.
 * A recusa vira aviso, porque não cabe mensagem embaixo de cada célula; a recarga desfaz a célula. */
function useAccessCommand() {
  const c = usePlanning();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (command: Command) => {
    if (c.state !== 'ready' || busy) return;
    setBusy(true);
    try {
      await c.execute(command);
    } catch (cause) {
      toast({ title: 'Não foi possível salvar.', description: cause instanceof Error ? cause.message : undefined, tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

/** Célula da grade. O estado vai no `aria-pressed`, no título e no visto, nunca só na cor. */
function Toggle({
  on,
  label,
  title,
  locked,
  busy,
  tourId,
  onClick,
}: {
  on: boolean;
  label: string;
  title: string;
  locked?: boolean;
  busy: boolean;
  tourId: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-tour={tourId}
      aria-pressed={on}
      aria-label={label}
      title={title}
      disabled={busy || locked}
      onClick={onClick}
      className={`mx-auto flex size-8 items-center justify-center rounded-lg border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-default ${
        on
          ? locked
            ? 'border-slate-200 bg-slate-100 text-slate-500'
            : 'border-primary bg-primary text-white hover:bg-primary-strong'
          : 'border-slate-300 bg-white text-transparent hover:border-primary hover:bg-primary-soft hover:text-primary/50'
      } ${busy ? 'opacity-60' : ''}`}
    >
      <Check size={16} strokeWidth={3} aria-hidden />
    </button>
  );
}

function AccessCell({ user, work }: { user: User; work: Work }) {
  const { busy, run } = useAccessCommand();
  // Administrador vê todas as obras (24/11/2026): a célula fica marcada e travada, como a dos módulos.
  const admin = user.role === 'admin';
  const granted = admin || user.workIds.includes(work.id);
  return (
    <Toggle
      tourId="config-user-works"
      on={granted}
      locked={admin}
      busy={busy}
      label={`${work.name} para ${user.name}`}
      title={
        admin
          ? `${work.name}: administradores veem todas as obras.`
          : `${user.name} · ${work.name}: ${granted ? 'liberada. Clique para revogar.' : 'sem acesso. Clique para liberar.'}`
      }
      onClick={() => run({ type: granted ? 'revoke_access' : 'grant_access', userId: user.id, workId: work.id })}
    />
  );
}

/** Aviso por e-mail da pessoa (regra 6 das classes): fica por pessoa, fora das classes, e grava como antes
 * (`set_module_access`, que desde 20/12/2026 só aceita aviso). O aviso não é acesso: o admin só recebe se estiver
 * marcado, então a célula dele vale e aceita o clique. */
function NoticeCell({ user, module }: { user: User; module: ModuleInfo }) {
  const { busy, run } = useAccessCommand();
  const granted = (user.modules ?? []).includes(module.section);
  return (
    <Toggle
      tourId="config-user-notices"
      on={granted}
      busy={busy}
      label={`${module.label} para ${user.name}`}
      title={`${user.name} · ${module.label} (${module.hint}): ${granted ? 'recebe. Clique para tirar.' : 'não recebe. Clique para marcar.'}`}
      onClick={() => run({ type: 'set_module_access', userId: user.id, section: module.section, enabled: !granted })}
    />
  );
}

const LAST_CLASS_TITLE = 'Toda pessoa precisa de ao menos uma classe.';
const LAST_CLASS_HINT = 'Dê outra classe antes de retirar esta.';

/** Célula da visão Classes: dá ou tira a classe da pessoa pela rota das classes, que recalcula os módulos dela (a
 * grade mostra a pessoa regravada por cima do planejamento, `mergeUsers`). A última classe não sai com um clique
 * (regra 10): o clique só explica, sem ir ao servidor. Admin vê todos os módulos e não precisa de classe (regra 7):
 * célula cinza, sem clique. */
function ClassCell({ user, userClass, classes }: { user: User; userClass: UserClass; classes: UserClassesState }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const admin = user.role === 'admin';
  const on = admin || (user.classIds ?? []).includes(userClass.id);
  const last = isLastClass(user, userClass.id);
  const click = async () => {
    if (busy || admin) return;
    if (last) {
      toast({ title: LAST_CLASS_TITLE, description: LAST_CLASS_HINT, tone: 'info' });
      return;
    }
    setBusy(true);
    try {
      await classes.run({ action: 'assign', userId: user.id, classId: userClass.id, enabled: !on });
    } catch (cause) {
      toast({ title: 'Não foi possível salvar.', description: cause instanceof Error ? cause.message : undefined, tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Toggle
      tourId="config-user-classes"
      on={on}
      locked={admin}
      busy={busy}
      label={`Classe ${userClass.name} para ${user.name}`}
      title={
        admin
          ? 'Administradores veem todos os módulos.'
          : last
            ? `${userClass.name} é a única classe de ${user.name}. ${LAST_CLASS_TITLE} ${LAST_CLASS_HINT}`
            : `${user.name} · ${userClass.name}: ${on ? 'tem a classe. Clique para retirar.' : 'sem a classe. Clique para dar.'}`
      }
      onClick={() => void click()}
    />
  );
}

/** Célula da visão "Acesso final" (regra 13), só de leitura: a marca diz se a pessoa abre o módulo e o título, de
 * qual classe ele vem. Em amarelo, o acesso anterior (antes das classes); em cinza, o admin, que vê tudo. */
type FinalTone = 'class' | 'legacy' | 'admin';
const FINAL_TONE: Record<FinalTone, string> = {
  class: 'border-primary bg-primary text-white',
  legacy: 'border-warning-ring bg-warning-soft text-warning',
  admin: 'border-slate-200 bg-slate-100 text-slate-500',
};
function FinalCell({ on, tone, label }: { on: boolean; tone: FinalTone; label: string }) {
  return (
    <span
      role="img"
      data-tour="config-user-final"
      aria-label={label}
      title={label}
      className={`mx-auto flex size-8 items-center justify-center rounded-lg border ${on ? FINAL_TONE[tone] : 'border-slate-200 bg-white text-transparent'}`}
    >
      <Check size={16} strokeWidth={3} aria-hidden />
    </span>
  );
}

/** Sugestão de classe para quem está com o acesso anterior (regra 14): a classe (ou a soma de duas) que reproduz o
 * acesso de hoje, com o que a pessoa ganha e perde, e "Aplicar", que troca o acesso anterior pela sugestão. */
function LegacySuggestion({ user, classes }: { user: User; classes: UserClassesState }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const suggestion = suggestClasses(user, classes.classes);
  if (!suggestion) return null;
  const names = suggestion.classIds.map(id => classes.classes.find(c => c.id === id)?.name ?? id);
  const detail = [
    suggestion.gains.length ? `Ganha: ${suggestion.gains.map(sectionLabel).join(', ')}.` : '',
    suggestion.losses.length ? `Perde: ${suggestion.losses.map(sectionLabel).join(', ')}.` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const apply = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await classes.run({ action: 'replace', userId: user.id, classIds: suggestion.classIds });
      toast({
        title: `${user.name} agora tem ${names.length === 1 ? `a classe ${names[0]}` : `as classes ${names.join(' e ')}`}.`,
        description: 'O acesso anterior deu lugar à soma das classes; os avisos por e-mail continuam como estavam.',
        tone: 'success',
      });
    } catch (cause) {
      toast({ title: 'Não foi possível salvar.', description: cause instanceof Error ? cause.message : undefined, tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="mt-1 block text-xs leading-snug text-slate-600" title={detail || undefined}>
      Sugestão: {suggestionLabel(suggestion, classes.classes)}.{' '}
      <button
        type="button"
        className="text-link text-xs"
        disabled={busy}
        onClick={() => void apply()}
        aria-label={`Aplicar a sugestão a ${user.name}: ${names.join(' + ')}`}
      >
        {busy ? 'Aplicando…' : 'Aplicar'}
      </button>
    </span>
  );
}

const BADGE = 'mt-1 inline-block rounded-md border px-1.5 py-0.5 text-[11px] font-bold';

/** Seletor "Papel", o tipo de usuário (05/11/2026): Consulta, TST, Planejador, Gestor e Admin. O TST
 * (técnico de segurança do trabalho) lança e finaliza apontamentos na aba 6 e consulta o resto do sistema;
 * no banco ele é o papel consulta com a marca `profiles.tst` (`typeToProfile`). O papel passa pelo
 * planejamento (`set_role`); a marca, que fica fora do `commit_planning`, pela rota própria, e a lista
 * recarrega depois. Admin já grava na aba 6 sem a marca. */
function RoleSelect({ user, self }: { user: User; self: boolean }) {
  const c = usePlanning();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const current = userType(user);
  const change = async (next: UserType) => {
    if (busy || c.state !== 'ready' || next === current) return;
    const target = typeToProfile(next);
    setBusy(true);
    try {
      if (target.role !== user.role) await c.execute({ type: 'set_role', userId: user.id, role: target.role });
      if (target.tst !== (user.tst === true)) {
        const res = await fetch('/api/seguranca/tst', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: user.id, enabled: target.tst }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error((body as { error?: string }).error ?? 'Não foi possível salvar.');
        await c.refresh();
      }
      if (next === 'tst')
        toast({
          title: `${user.name} agora é TST.`,
          description: 'Lança e finaliza apontamentos na aba 6, Segurança do trabalho, nas obras liberadas; no resto do sistema, consulta.',
          tone: 'success',
        });
    } catch (cause) {
      toast({ title: 'Não foi possível salvar.', description: cause instanceof Error ? cause.message : undefined, tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <select
      data-tour="config-user-role"
      className="field w-auto py-1 text-xs"
      value={current}
      disabled={busy || self}
      aria-label={`Papel de ${user.name}`}
      title={self ? 'Ninguém tira o próprio acesso de administrador.' : current === 'tst' ? 'Técnico de segurança do trabalho' : undefined}
      onChange={e => void change(e.target.value as UserType)}
    >
      {USER_TYPE_ORDER.map(type => (
        <option key={type} value={type}>
          {USER_TYPE_LABELS[type]}
        </option>
      ))}
    </select>
  );
}

/** Chave "Resumo semanal" (12/11/2026, regra 18 do modelo "Dashboards completos e resumo semanal"): só nas linhas
 * de admin. Quem a tem ligada recebe, todo sábado às 08:00, o e-mail com o placar da semana (planejamento,
 * histograma e produtividade por obra). Fica em `profiles.weekly_summary` (migração 0050), fora do
 * `commit_planning`, e por isso grava pela rota própria e recarrega a lista, como a marca de TST. Sem a
 * migração aplicada, a rota responde pedindo a 0050 e nada muda. */
type WeeklyDelivery = { text: string; tone: 'ok' | 'neutral' | 'bad' };
/** Uma leitura de `GET /api/dashboard/resumo-semanal` por tela, dividida entre as linhas dos admins (regra 11 do
 * relatório semanal, 01/12/2026); refeita depois de ligar ou desligar a chave. */
let deliveryRequest: Promise<Record<string, WeeklyDelivery>> | null = null;
function loadDelivery(): Promise<Record<string, WeeklyDelivery>> {
  deliveryRequest ??= fetch('/api/dashboard/resumo-semanal', { cache: 'no-store' })
    .then(res => (res.ok ? res.json() : { status: {} }))
    .then((body: { status?: Record<string, WeeklyDelivery> }) => body.status ?? {})
    .catch(() => ({}));
  return deliveryRequest;
}
const DELIVERY_TONE: Record<WeeklyDelivery['tone'], string> = {
  ok: 'text-emerald-700',
  neutral: 'text-slate-500',
  bad: 'text-red-700',
};

function WeeklySummaryToggle({ user }: { user: User }) {
  const c = usePlanning();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const enabled = user.weeklySummary === true;
  const [delivery, setDelivery] = useState<WeeklyDelivery | undefined>();
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void loadDelivery().then(status => {
      if (alive) setDelivery(status[user.id]);
    });
    return () => {
      alive = false;
    };
  }, [enabled, user.id]);
  const change = async (next: boolean) => {
    if (busy || c.state !== 'ready') return;
    setBusy(true);
    try {
      const res = await fetch('/api/dashboard/resumo-semanal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: user.id, enabled: next }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((body as { error?: string }).error ?? 'Não foi possível salvar.');
      deliveryRequest = null;
      await c.refresh();
      toast({
        title: next ? `${user.name} passa a receber o relatório semanal.` : `${user.name} deixa de receber o relatório semanal.`,
        description: next ? 'O e-mail sai todo sábado, às 08:00, com a semana que acabou e todos os indicadores.' : undefined,
        tone: 'success',
      });
    } catch (cause) {
      toast({ title: 'Não foi possível salvar.', description: cause instanceof Error ? cause.message : undefined, tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-1.5">
      <label
        data-tour="config-user-weekly"
        className="flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-500"
        title="Recebe por e-mail, todo sábado às 08:00, o relatório da semana com todos os indicadores das obras: quem cumpriu o planejamento e os lançamentos, prazo, controles de obra, SST e uso do sistema."
      >
        <input
          type="checkbox"
          className={CHECKBOX}
          checked={enabled}
          disabled={busy}
          onChange={e => void change(e.target.checked)}
          aria-label={`${user.name} recebe o relatório semanal por e-mail`}
        />
        Resumo semanal
      </label>
      {enabled && delivery && (
        <p
          data-tour="config-user-weekly-status"
          className={`mt-0.5 max-w-[16rem] text-[11px] leading-snug ${DELIVERY_TONE[delivery.tone]}`}
        >
          {delivery.text}
        </p>
      )}
    </div>
  );
}

function DeleteUserButton({ user, onDone }: { user: User; onDone: () => void }) {
  const confirm = useConfirm();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      data-tour="config-user-delete"
      disabled={busy}
      aria-label={`Excluir ${user.name}`}
      title="Excluir usuário"
      className="mx-auto flex size-8 items-center justify-center rounded-lg border border-transparent text-slate-400 transition-colors hover:border-danger-ring hover:bg-danger-soft hover:text-danger focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
      onClick={async () => {
        // O diálogo do sistema no lugar do `window.confirm`: mesmo visual, foco preso, Esc cancela.
        const ok = await confirm({
          title: `Excluir ${user.name}?`,
          description:
            'A pessoa perde o perfil no Obra 360 (papel, obras, classes e avisos). Se o Obra 360 continuar liberado para ela no Portal Inteligência, ela volta a entrar como consulta, sem obra: para tirar o acesso de vez, revogue também no Portal.',
          confirmLabel: 'Excluir usuário',
          tone: 'danger',
        });
        if (!ok) return;
        setBusy(true);
        try {
          const res = await fetch(`/api/admin/users/${user.id}`, { method: 'DELETE' });
          const body = await res.json();
          if (!res.ok) throw new Error(body.error ?? 'Não foi possível excluir.');
          toast({ title: `${user.name} foi excluído.`, tone: 'success' });
          onDone();
        } catch (cause) {
          toast({ title: 'Não foi possível excluir.', description: cause instanceof Error ? cause.message : undefined, tone: 'danger' });
        } finally {
          setBusy(false);
        }
      }}
    >
      <Trash2 size={15} aria-hidden />
    </button>
  );
}

const HEAD =
  'sticky top-0 z-20 border-b border-brand-100 bg-brand-50 px-3 py-2.5 text-[11px] font-bold uppercase tracking-wider text-brand-800';
const CELL = 'border-b border-slate-100 px-2 py-2 align-middle group-hover:bg-brand-50';
const CHECKBOX = 'size-4 shrink-0 cursor-pointer accent-primary disabled:cursor-default';

const people = (n: number) => (n === 1 ? '1 pessoa' : `${n} pessoas`);
/** Liberação em lote (08/11/2026): o admin marca várias pessoas na grade e libera ou revoga de uma vez, em vez de um
 * clique por célula. A barra aparece em qualquer visão da grade e a escolha não se perde ao trocar de visão. A seleção
 * sobrevive à pesquisa e aos filtros, para dar para montar a turma pesquisando nome a nome; quem saiu da lista
 * continua marcado, entra no lote e a barra avisa quantos são. Desde as classes de usuário (20/12/2026, regra 12) os
 * campos são Obras, Classes e Avisos (no lugar de Módulos), e o mesmo lote pode levar os três: obras e avisos numa
 * gravação só do planejamento (`set_access_batch`), classes pela rota das classes, antes. Os botões dizem quantas
 * pessoas mudam de fato, pelas mesmas contas do servidor (`accessBatchChange` e `classBatchChange`); a revogação
 * nunca tira a única classe de ninguém, e quem ficaria sem classe fica como está. */
type BulkOption = { id: string; short: string; name: string };
const NOTICE_OPTIONS: BulkOption[] = NOTICE_MODULES.map(m => ({ id: m.section, short: noticeChip(m), name: m.label }));

function BulkAccessBar({
  selected,
  hidden,
  works,
  classes,
  classesReady,
  onClear,
}: {
  selected: User[];
  hidden: number;
  works: Work[];
  classes: UserClassesState;
  /** As classes existem e podem entrar no lote (migração 0083 aplicada e ao menos uma classe cadastrada). */
  classesReady: boolean;
  onClear: () => void;
}) {
  const c = usePlanning();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [workTargets, setWorkTargets] = useState<string[]>([]);
  const [classTargets, setClassTargets] = useState<string[]>([]);
  const [noticeTargets, setNoticeTargets] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const workOptions: BulkOption[] = works.map(w => ({ id: w.id, short: w.code, name: w.name }));
  const classOptions: BulkOption[] = classesReady ? classes.classes.map(k => ({ id: k.id, short: k.name, name: k.name })) : [];
  const order = classOptions.map(o => o.id);
  // Obra ou classe excluída enquanto a barra está aberta sai do lote sozinha: a escolha é lida contra as listas atuais.
  const chosenWorks = workOptions.filter(o => workTargets.includes(o.id));
  const chosenClasses = classOptions.filter(o => classTargets.includes(o.id));
  const chosenNotices = NOTICE_OPTIONS.filter(o => noticeTargets.includes(o.id));
  const any = chosenWorks.length + chosenClasses.length + chosenNotices.length > 0;
  const accessBatch = (enabled: boolean) =>
    chosenWorks.length || chosenNotices.length
      ? {
          ...(chosenWorks.length ? { workIds: chosenWorks.map(o => o.id) } : {}),
          ...(chosenNotices.length ? { sections: chosenNotices.map(o => o.id) } : {}),
          enabled,
        }
      : null;
  const classIds = chosenClasses.map(o => o.id);
  const accessChanging = (enabled: boolean) => {
    const batch = accessBatch(enabled);
    return batch ? selected.filter(user => accessBatchChange(user, batch)) : [];
  };
  const classChanging = (enabled: boolean) =>
    classIds.length ? selected.filter(user => classBatchChange(user, { classIds, enabled }, order)) : [];
  const plan = (enabled: boolean) => {
    const access = accessChanging(enabled);
    const cls = classChanging(enabled);
    const ids = new Set([...access, ...cls].map(u => u.id));
    return { access, cls, users: selected.filter(u => ids.has(u.id)) };
  };
  const grant = plan(true);
  const revoke = plan(false);
  const what = bulkAccessLabel({
    works: chosenWorks.map(o => o.name),
    classes: chosenClasses.map(o => o.name),
    notices: chosenNotices.map(o => o.name),
  });

  const apply = async (enabled: boolean) => {
    const { access, cls, users } = enabled ? grant : revoke;
    if (busy || c.state !== 'ready' || users.length === 0) return;
    if (!enabled) {
      const ok = await confirm({
        title: `Revogar ${what} de ${people(users.length)}?`,
        description: [
          chosenWorks.length ? 'Quem perde a obra deixa de vê-la na lista de obras.' : '',
          chosenClasses.length ? 'Quem perde a classe deixa de ver os módulos que vinham só dela; ninguém fica sem a única classe.' : '',
          chosenNotices.length ? 'Quem perde o aviso deixa de receber o e-mail dele.' : '',
          'Dá para liberar de novo pela mesma barra ou pela célula.',
        ]
          .filter(Boolean)
          .join(' '),
        confirmLabel: 'Revogar',
        tone: 'danger',
      });
      if (!ok) return;
    }
    setBusy(true);
    let classesSaved = false;
    try {
      // Classes primeiro (rota própria); obras e avisos depois, numa gravação só do planejamento.
      if (cls.length) {
        await classes.run({ action: 'batch', userIds: cls.map(u => u.id), classIds, enabled });
        classesSaved = true;
      }
      const batch = accessBatch(enabled);
      if (batch && access.length) await c.execute({ type: 'set_access_batch', userIds: access.map(u => u.id), ...batch });
      toast({
        title: enabled ? `Acesso liberado: ${what} para ${people(users.length)}.` : `Acesso revogado: ${what} de ${people(users.length)}.`,
        tone: 'success',
      });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : undefined;
      toast({
        title: 'Não foi possível salvar.',
        description: classesSaved ? `As classes foram gravadas; obras e avisos, não. ${message ?? ''}`.trim() : message,
        tone: 'danger',
      });
    } finally {
      setBusy(false);
    }
  };

  const chip = (on: boolean) =>
    `rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
      on
        ? 'border-primary bg-primary text-white hover:bg-primary-strong'
        : 'border-slate-200 bg-white text-slate-600 hover:border-primary hover:text-primary-ink'
    }`;
  // Admin vê todos os módulos e não usa classe: no lote, as classes não valem para ele; obras e avisos, sim.
  const admins = chosenClasses.length ? selected.filter(u => u.role === 'admin').length : 0;
  const others = [chosenWorks.length ? 'as obras' : '', chosenNotices.length ? 'os avisos' : ''].filter(Boolean).join(' e ');
  const adminHint =
    admins === 0
      ? ''
      : others
        ? admins === 1
          ? `1 admin não usa classe (vê todos os módulos); para ele só ${others} mudam.`
          : `${admins} admins não usam classe (veem todos os módulos); para eles só ${others} mudam.`
        : admins === selected.length
          ? 'Admins não usam classe: veem todos os módulos.'
          : admins === 1
            ? '1 admin não usa classe e fica de fora.'
            : `${admins} admins não usam classe e ficam de fora.`;
  // Regra 10 no lote: a revogação não tira a única classe de ninguém.
  const kept = classIds.length ? selected.filter(u => losesLastClass(u, classIds, order)).length : 0;
  const keptHint =
    kept === 0
      ? ''
      : kept === 1
        ? 'Na revogação, 1 ficaria sem classe e fica como está.'
        : `Na revogação, ${kept} ficariam sem classe e ficam como estão.`;
  const hint = any
    ? [adminHint, keptHint].filter(Boolean).join(' ')
    : classOptions.length
      ? 'Escolha obras, classes, avisos ou mais de um.'
      : 'Escolha obras, avisos ou os dois.';

  const group = (
    label: string,
    groupLabel: string,
    allLabel: string | null,
    options: BulkOption[],
    targets: string[],
    setTargets: (update: (current: string[]) => string[]) => void,
    obras: boolean,
  ) => {
    const all = options.length > 0 && options.every(o => targets.includes(o.id));
    return (
      <div role="group" aria-label={groupLabel} className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 w-16 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</span>
        {allLabel && (
          <button
            type="button"
            aria-pressed={all}
            className={chip(all)}
            disabled={busy || options.length === 0}
            onClick={() => setTargets(() => (all ? [] : options.map(o => o.id)))}
          >
            {allLabel}
          </button>
        )}
        {options.map(o => {
          const on = targets.includes(o.id);
          return (
            <button
              key={o.id}
              type="button"
              aria-pressed={on}
              aria-label={obras ? `${o.name} (${o.short})` : o.name}
              title={o.name}
              className={chip(on)}
              disabled={busy}
              onClick={() => setTargets(current => (on ? current.filter(id => id !== o.id) : [...current, o.id]))}
            >
              {o.short}
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div
      role="region"
      aria-label="Usuários selecionados"
      data-tour="config-users-bulk"
      className="space-y-2 border-b border-primary-ring bg-primary-soft px-4 py-3"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-sm font-semibold text-slate-800" aria-live="polite">
          {selected.length === 1 ? '1 usuário selecionado' : `${selected.length} usuários selecionados`}
        </span>
        {hidden > 0 && (
          <span className="text-xs text-slate-500">
            {hidden === 1 ? '1 está fora da lista atual e também entra.' : `${hidden} estão fora da lista atual e também entram.`}
          </span>
        )}
        <button type="button" className="text-link text-xs" onClick={onClear} disabled={busy}>
          Limpar seleção
        </button>
      </div>
      {group('Obras', 'Obras do lote', 'Todas', workOptions, workTargets, setWorkTargets, true)}
      {classOptions.length > 0 && group('Classes', 'Classes do lote', 'Todas', classOptions, classTargets, setClassTargets, false)}
      {group('Avisos', 'Avisos por e-mail do lote', null, NOTICE_OPTIONS, noticeTargets, setNoticeTargets, false)}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="button px-3 py-1.5 text-xs"
          disabled={busy || grant.users.length === 0}
          onClick={() => void apply(true)}
          title={grant.users.length === 0 && any ? 'Todos os selecionados já têm esse acesso.' : undefined}
        >
          <CheckCheck size={14} aria-hidden />
          {busy ? 'Salvando…' : grant.users.length ? `Liberar para ${people(grant.users.length)}` : 'Liberar'}
        </button>
        <button
          type="button"
          className="button-ghost px-3 py-1.5 text-xs"
          disabled={busy || revoke.users.length === 0}
          onClick={() => void apply(false)}
          title={revoke.users.length === 0 && any ? 'Nenhum dos selecionados perde esse acesso.' : undefined}
        >
          <X size={14} aria-hidden />
          {revoke.users.length ? `Revogar de ${people(revoke.users.length)}` : 'Revogar'}
        </button>
        {hint && <span className="text-xs text-slate-500">{hint}</span>}
      </div>
    </div>
  );
}

function SortHeader({
  label,
  sortKey,
  sort,
  onSort,
  className,
  lead,
}: {
  label: string;
  sortKey: UserSortKey;
  sort: UserSort;
  onSort: (key: UserSortKey) => void;
  className: string;
  /** O que vem antes do rótulo, na mesma célula (a caixa "selecionar todos" da coluna Usuário). */
  lead?: ReactNode;
}) {
  const active = sort.key === sortKey ? sort.dir : undefined;
  const order = sortKey === 'name' ? (active === 'asc' ? 'Z a A' : 'A a Z') : active === 'asc' ? 'admin primeiro' : 'consulta primeiro';
  return (
    <th scope="col" aria-sort={active === 'asc' ? 'ascending' : active === 'desc' ? 'descending' : 'none'} className={className}>
      <span className="inline-flex items-center gap-2.5">
        {lead}
        <button
          type="button"
          onClick={() => onSort(sortKey)}
          title={`Ordenar por ${label.toLowerCase()} (${order})`}
          className="inline-flex items-center gap-1 rounded uppercase tracking-wider hover:text-primary-ink focus-visible:outline-2 focus-visible:outline-primary"
        >
          {label}
          {active === 'asc' ? (
            <ArrowUp size={12} aria-hidden />
          ) : active === 'desc' ? (
            <ArrowDown size={12} aria-hidden />
          ) : (
            <ArrowUpDown size={12} className="opacity-40" aria-hidden />
          )}
        </button>
      </span>
    </th>
  );
}

export function UsersTable({
  users,
  works,
  emails,
  actorId,
  classes,
  onDeleted,
}: {
  /** As pessoas do planejamento já com as classes gravadas por cima (`UserClassesState.mergeUsers`). */
  users: User[];
  works: Work[];
  emails: Record<string, string>;
  actorId: string;
  classes: UserClassesState;
  onDeleted: () => void;
}) {
  const [filter, setFilter] = useState<UserFilter>(EMPTY_USER_FILTER);
  const [sort, setSort] = useState<UserSort>(DEFAULT_USER_SORT);
  const [view, setView] = useState<View>('obras');
  // Seleção para o lote (08/11/2026), por id: não se perde ao pesquisar, filtrar, ordenar ou trocar de visão.
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  // Última caixa clicada, para Shift+clique marcar (ou desmarcar) o intervalo até ela na ordem da lista.
  const anchor = useRef<string | null>(null);
  // As classes já existem no banco e têm ao menos uma cadastrada. Sem a 0083 (ou ainda lendo), ninguém tem classe
  // gravada: os rótulos "Sem classe" e "Acesso anterior" e o filtro de classe ficariam errados para todos.
  const classesReady = !classes.loading && !classes.unavailable && classes.classes.length > 0;
  const classIds = useMemo(() => classes.classes.map(k => k.id), [classes.classes]);
  // Classe excluída (ou classes fora do ar) com o filtro nela: o filtro volta para "Todas as classes".
  const classFilterValid =
    !filter.classId ||
    (classesReady && (filter.classId === NO_CLASS || filter.classId === LEGACY_ACCESS || classIds.includes(filter.classId)));
  const activeFilter = useMemo(() => (classFilterValid ? filter : { ...filter, classId: '' }), [filter, classFilterValid]);
  const rows = useMemo(() => listUsers(users, emails, activeFilter, sort), [users, emails, activeFilter, sort]);
  const columns = useMemo(() => worksByName(works), [works]);
  const classColumns = classesReady ? classes.classes : [];
  const patch = (change: Partial<UserFilter>) => setFilter(current => ({ ...current, ...change }));
  const total = users.length === 1 ? '1 usuário' : `${users.length} usuários`;
  const shown = rows.length === users.length ? total : `${rows.length} de ${total}`;
  const span =
    3 + (view === 'obras' ? columns.length : view === 'classes' ? classColumns.length + NOTICE_MODULES.length : CLASS_MODULES.length);
  // Quem foi excluído some da seleção sozinho: ela é lida contra a lista de usuários.
  const selectedUsers = users.filter(u => selected.has(u.id));
  const listedSelected = rows.filter(u => selected.has(u.id)).length;
  const allListed = rows.length > 0 && listedSelected === rows.length;
  const mark = (ids: readonly string[], on: boolean) =>
    setSelected(current => {
      const next = new Set(current);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  const toggleRow = (userId: string, on: boolean, range: boolean) => {
    const from = range && anchor.current ? rows.findIndex(u => u.id === anchor.current) : -1;
    const to = rows.findIndex(u => u.id === userId);
    mark(from >= 0 ? rows.slice(Math.min(from, to), Math.max(from, to) + 1).map(u => u.id) : [userId], on);
    anchor.current = userId;
  };

  // Na visão Classes, o que impede as colunas de classe; as colunas dos avisos continuam valendo.
  const classesNotice =
    view !== 'classes' ? null : classes.unavailable ? (
      <Callout tone="warning" role="status">
        As classes de usuário dependem da migração 0083, que ainda não está aplicada no banco (veja em Banco de dados, abaixo). Até lá, os
        módulos de cada pessoa ficam como estão (a visão Acesso final mostra quais são); os avisos por e-mail continuam nas colunas abaixo.
      </Callout>
    ) : classes.error && !classes.classes.length ? (
      <Callout tone="danger" role="alert">
        {classes.error}{' '}
        <button type="button" className="text-link" onClick={() => void classes.reload()}>
          Tentar de novo
        </button>
      </Callout>
    ) : classes.loading ? (
      <p role="status" className="text-xs text-slate-500">
        Carregando as classes de usuário…
      </p>
    ) : !classes.classes.length ? (
      <Callout tone="info" role="status">
        Nenhuma classe cadastrada ainda: crie a primeira no quadro Classes de usuário, acima, e volte aqui para dar a classe a cada pessoa.
        Os avisos por e-mail continuam nas colunas abaixo.
      </Callout>
    ) : null;

  const finalCell = (user: User, module: ModuleInfo) => {
    const status = classStatus(user);
    if (status === 'admin') return <FinalCell on tone="admin" label={`${module.label}: administradores veem todos os módulos.`} />;
    const on = (user.modules ?? []).includes(module.section);
    if (!on) return <FinalCell on={false} tone="class" label={`${user.name} · ${module.label}: sem acesso.`} />;
    if (classesReady && status === 'legacy')
      return <FinalCell on tone="legacy" label={`${user.name} · ${module.label}: acesso anterior (antes das classes).`} />;
    const from = classesReady ? (moduleSources(user, classes.classes)[module.section]?.classes ?? []) : [];
    return (
      <FinalCell on tone="class" label={`${user.name} · ${module.label}: ${from.length ? `vem de: ${from.join(', ')}.` : 'liberado.'}`} />
    );
  };

  const headerCount = (count: number) => (
    <span className="mt-0.5 block text-[10px] font-semibold normal-case tracking-normal tabular-nums text-slate-500">{count}</span>
  );

  return (
    <div data-tour="config-users" className="panel overflow-hidden">
      <div data-tour="config-users-filters" className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
        <label className="relative block w-full sm:w-64">
          <Search aria-hidden size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={filter.query}
            onChange={e => patch({ query: e.target.value })}
            aria-label="Pesquisar usuário por nome ou e-mail"
            placeholder="Pesquisar nome ou e-mail"
            className="field py-1.5 pl-7 text-xs"
          />
        </label>
        <select
          aria-label="Filtrar por papel"
          className="field w-auto py-1.5 text-xs"
          value={filter.role}
          onChange={e => patch({ role: e.target.value as UserFilter['role'] })}
        >
          <option value="">Todos os papéis</option>
          {USER_TYPE_ORDER.map(type => (
            <option key={type} value={type}>
              {USER_TYPE_LABELS[type]}
            </option>
          ))}
        </select>
        <select
          aria-label="Filtrar por obra"
          className="field w-auto max-w-56 py-1.5 text-xs"
          value={filter.workId}
          onChange={e => patch({ workId: e.target.value })}
        >
          <option value="">Todas as obras</option>
          <option value={NO_WORK}>Sem obra liberada</option>
          {columns.map(w => (
            <option key={w.id} value={w.id}>
              Com acesso a {w.name}
            </option>
          ))}
        </select>
        {classesReady && (
          <select
            aria-label="Filtrar por classe"
            className="field w-auto max-w-56 py-1.5 text-xs"
            value={activeFilter.classId ?? ''}
            onChange={e => patch({ classId: e.target.value })}
          >
            <option value="">Todas as classes</option>
            <option value={NO_CLASS}>Sem classe</option>
            <option value={LEGACY_ACCESS}>Acesso anterior (a conferir)</option>
            {classes.classes.map(k => (
              <option key={k.id} value={k.id}>
                Com a classe {k.name}
              </option>
            ))}
          </select>
        )}
        {isFiltered(activeFilter) && (
          <button type="button" className="text-link text-xs" onClick={() => setFilter(EMPTY_USER_FILTER)}>
            Limpar filtros
          </button>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <span className="text-xs tabular-nums text-slate-500" aria-live="polite">
            {shown}
          </span>
          <div
            data-tour="config-users-view"
            role="group"
            aria-label="Mostrar acessos por"
            className="inline-flex rounded-lg border border-slate-200 bg-slate-100/70 p-1"
          >
            {(['obras', 'classes', 'acesso'] as const).map(v => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${view === v ? 'bg-white text-primary-ink shadow-sm ring-1 ring-primary-ring' : 'text-slate-600 hover:text-slate-900'}`}
              >
                {VIEW_LABELS[v]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {selectedUsers.length > 0 && (
        <BulkAccessBar
          selected={selectedUsers}
          hidden={selectedUsers.length - listedSelected}
          works={columns}
          classes={classes}
          classesReady={classesReady}
          onClear={() => {
            setSelected(new Set());
            anchor.current = null;
          }}
        />
      )}

      {classesNotice && <div className="border-b border-slate-100 px-4 py-3">{classesNotice}</div>}

      <div className="max-h-[70vh] overflow-auto custom-scrollbar" role="region" aria-label="Grade de acessos" tabIndex={0}>
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <SortHeader
                label="Usuário"
                sortKey="name"
                sort={sort}
                onSort={key => setSort(current => nextUserSort(current, key))}
                className={`${HEAD} left-0 z-30 min-w-40 border-r text-left sm:min-w-56`}
                lead={
                  <input
                    type="checkbox"
                    data-tour="config-users-select"
                    className={CHECKBOX}
                    checked={allListed}
                    disabled={rows.length === 0}
                    ref={el => {
                      if (el) el.indeterminate = listedSelected > 0 && !allListed;
                    }}
                    onChange={() =>
                      mark(
                        rows.map(u => u.id),
                        !allListed,
                      )
                    }
                    aria-label={allListed ? 'Desmarcar os usuários listados' : 'Selecionar todos os usuários listados'}
                    title={allListed ? 'Desmarcar os usuários listados' : 'Selecionar todos os usuários listados'}
                  />
                }
              />
              <SortHeader
                label="Papel"
                sortKey="role"
                sort={sort}
                onSort={key => setSort(current => nextUserSort(current, key))}
                className={`${HEAD} text-left`}
              />
              {view === 'obras' &&
                columns.map(work => {
                  const count = rows.filter(u => u.workIds.includes(work.id)).length;
                  return (
                    <th
                      key={work.id}
                      scope="col"
                      title={`${work.name}: ${count} de ${rows.length} usuários listados com acesso`}
                      className={`${HEAD} min-w-[5.5rem] text-center align-bottom`}
                    >
                      <span className="block">{work.code}</span>
                      <span className="mx-auto block max-w-[5.5rem] truncate text-[10px] font-medium normal-case tracking-normal text-brand-700">
                        {work.name}
                      </span>
                      {headerCount(count)}
                    </th>
                  );
                })}
              {view === 'classes' && (
                <>
                  {classColumns.map(k => {
                    const count = rows.filter(u => u.role !== 'admin' && (u.classIds ?? []).includes(k.id)).length;
                    return (
                      <th
                        key={k.id}
                        scope="col"
                        title={`${k.name}${k.description ? ` (${k.description})` : ''}: ${count} de ${rows.length} usuários listados com a classe`}
                        className={`${HEAD} min-w-[5.5rem] text-center align-bottom`}
                      >
                        <span className="mx-auto block max-w-[6.5rem] text-[11px] leading-tight">{k.name}</span>
                        {headerCount(count)}
                      </th>
                    );
                  })}
                  {NOTICE_MODULES.map((module, i) => {
                    const count = rows.filter(u => (u.modules ?? []).includes(module.section)).length;
                    return (
                      <th
                        key={module.section}
                        scope="col"
                        title={`${module.label} (${module.hint}): ${count} de ${rows.length} usuários listados recebem`}
                        className={`${HEAD} min-w-[5rem] text-center align-bottom ${i === 0 ? 'border-l-2 border-l-slate-200' : ''}`}
                      >
                        <span className="mx-auto block max-w-[5.5rem] text-[11px] leading-tight">{noticeColumn(module)}</span>
                        {headerCount(count)}
                      </th>
                    );
                  })}
                </>
              )}
              {view === 'acesso' &&
                CLASS_MODULES.map(module => {
                  const count = rows.filter(u => u.role === 'admin' || (u.modules ?? []).includes(module.section)).length;
                  return (
                    <th
                      key={module.section}
                      scope="col"
                      title={`${module.label} (${module.hint}): ${count} de ${rows.length} usuários listados com acesso`}
                      className={`${HEAD} min-w-[5.5rem] text-center align-bottom`}
                    >
                      <span className="mx-auto block max-w-[6rem] text-[11px] leading-tight">{module.label}</span>
                      {headerCount(count)}
                    </th>
                  );
                })}
              <th scope="col" className={`${HEAD} w-12`}>
                <span className="sr-only">Excluir</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={span} className="px-4 py-8 text-center text-sm text-slate-500">
                  Nenhum usuário com esses filtros.{' '}
                  <button type="button" className="text-link" onClick={() => setFilter(EMPTY_USER_FILTER)}>
                    Limpar filtros
                  </button>
                </td>
              </tr>
            )}
            {rows.map(user => {
              const self = user.id === actorId;
              const checked = selected.has(user.id);
              const cell = `${CELL} ${checked ? 'bg-primary-soft' : ''}`;
              // Sem classes no ar, ninguém tem classe gravada: os rótulos de classe não aparecem.
              const status = classesReady ? classStatus(user) : null;
              return (
                <tr key={user.id} className="group">
                  <th
                    scope="row"
                    className={`sticky left-0 z-10 max-w-44 border-b border-r border-slate-100 px-3 py-2 text-left font-normal group-hover:bg-brand-50 sm:max-w-72 sm:px-4 ${checked ? 'bg-primary-soft' : 'bg-white'}`}
                  >
                    <span className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        className={`${CHECKBOX} mt-0.5`}
                        checked={checked}
                        onChange={e => toggleRow(user.id, e.target.checked, (e.nativeEvent as MouseEvent).shiftKey === true)}
                        aria-label={`Selecionar ${user.name}`}
                        title="Selecionar para liberar ou revogar em lote (Shift+clique marca o intervalo)"
                      />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                          <span className="truncate">{user.name}</span>
                          {self && <span className="badge-muted shrink-0">você</span>}
                        </span>
                        <span className="block truncate text-xs text-slate-400">{emails[user.id] ?? '—'}</span>
                        {view === 'obras' && user.workIds.length === 0 && (
                          <span className="block text-xs font-semibold text-warning">Sem obra liberada</span>
                        )}
                        {status === 'legacy' && (
                          <span
                            className={`${BADGE} border-warning-ring bg-warning-soft text-warning`}
                            title="Ainda sem classe depois da troca: mantém o acesso de antes até você aplicar uma classe."
                          >
                            Acesso anterior · {modulesCount(legacyModules(user).length)}
                          </span>
                        )}
                        {status === 'legacy' && view === 'classes' && <LegacySuggestion user={user} classes={classes} />}
                        {status === 'none' && (
                          <span
                            className={`${BADGE} border-danger-ring bg-danger-soft text-danger`}
                            title="Sem classe e sem módulo: a pessoa não abre nenhum módulo. Dê ao menos uma classe na visão Classes."
                          >
                            Sem classe
                          </span>
                        )}
                      </span>
                    </span>
                  </th>
                  <td className={cell}>
                    <RoleSelect user={user} self={self} />
                    {user.role === 'admin' && <WeeklySummaryToggle user={user} />}
                  </td>
                  {view === 'obras' &&
                    columns.map(work => (
                      <td key={work.id} className={`${cell} text-center`}>
                        <AccessCell user={user} work={work} />
                      </td>
                    ))}
                  {view === 'classes' && (
                    <>
                      {classColumns.map(k => (
                        <td key={k.id} className={`${cell} text-center`}>
                          <ClassCell user={user} userClass={k} classes={classes} />
                        </td>
                      ))}
                      {NOTICE_MODULES.map((module, i) => (
                        <td key={module.section} className={`${cell} text-center ${i === 0 ? 'border-l-2 border-l-slate-200' : ''}`}>
                          <NoticeCell user={user} module={module} />
                        </td>
                      ))}
                    </>
                  )}
                  {view === 'acesso' &&
                    CLASS_MODULES.map(module => (
                      <td key={module.section} className={`${cell} text-center`}>
                        {finalCell(user, module)}
                      </td>
                    ))}
                  <td className={`${cell} text-center`}>{!self && <DeleteUserButton user={user} onDone={onDeleted} />}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">
        {view === 'obras' &&
          'Clique na célula para liberar ou revogar a obra; vale na hora, sem botão de salvar. Quem não tem a obra liberada não a vê na lista de obras, e as classes da pessoa valem em todas as obras liberadas para ela. Administradores veem todas as obras (células em cinza). O número no cabeçalho é quantos dos usuários listados têm a obra.'}
        {view === 'classes' &&
          'Cada coluna é uma classe: clique na célula para dar ou tirar a classe da pessoa; vale na hora. O que cada classe abre se define no quadro Classes de usuário, acima, e a pessoa recebe a soma das classes dela em todas as obras liberadas para ela. A última classe de alguém não se retira com um clique: dê outra classe antes (para cortar todo o acesso, retire as obras ou exclua o usuário). As últimas colunas são os avisos por e-mail, que ficam por pessoa: dizem quem recebe o e-mail na obra e não abrem tela. Administradores veem todos os módulos (células das classes em cinza) e só recebem os avisos marcados. “Acesso anterior” é quem ainda não recebeu classe depois da troca: mantém o acesso de antes até você aplicar a sugestão ao lado do nome ou outra classe.'}
        {view === 'acesso' &&
          `Só leitura: o que cada pessoa abre de fato, a soma das classes dela. Passe o mouse na marca para ver de qual classe ela vem; em amarelo, o acesso anterior, de antes das classes. Para mudar, troque a classe da pessoa (visão Classes) ou o que a classe abre (quadro Classes de usuário). ${OPEN_MODULES.map(m => m.label).join(' e ')} são abertos a todos e não aparecem aqui. Administradores veem todos os módulos (células em cinza).`}{' '}
        Para várias pessoas de uma vez, marque a caixa ao lado do nome (Shift+clique marca o intervalo; a do cabeçalho marca todos os
        listados), escolha obras, classes e avisos na barra que aparece (dá para levar os três no mesmo lote) e clique em Liberar ou
        Revogar. O papel TST (técnico de segurança do trabalho) lança e finaliza apontamentos na Segurança do trabalho, nas obras liberadas,
        e consulta o resto do sistema.
      </p>
    </div>
  );
}
