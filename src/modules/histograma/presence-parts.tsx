'use client';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ClipboardCheck, Copy, MessageCircle, MoreHorizontal, Share2, X } from 'lucide-react';
import {
  HAND,
  MANUAL_MARKS,
  MARK_EMOJI,
  MARK_LABEL,
  PRESENCE_LIMITS,
  isCleared,
  type PortalWorker,
  type PresenceEntry,
  type PresenceList,
  type PresenceMark,
} from '@/domain/presence';
import { Callout } from '@/modules/planejamento/ui';
import { NameCombo, type NameComboTexts } from '@/modules/layout/name-combo';
import type { NameChoice } from '@/domain/headcount';
import { copyLine, duplicateEntry, flagLine, portalNamesakes, postLine, presenceTimeline, type AvulsoInput } from './presence-logic';

/** Peças da tela da lista de presença (03/12/2026): a marca, o menu ⋯ da linha, os diálogos (trocar à mão, mensagem),
 * o formulário do avulso e o histórico. A tela que junta tudo está em `presence-view.tsx`. */

/** As cores das marcas, como no modelo aprovado: ✅ verde, ⭕ âmbar, ❌ vermelho, 🟡 amarelo. A cor nunca vem sozinha:
 * o emoji e o rótulo (para leitor de tela) vão junto. */
export const MARK_TONE: Record<PresenceMark, { badge: string; text: string }> = {
  liberado: { badge: 'bg-emerald-50 text-emerald-800 ring-emerald-200', text: 'text-emerald-800' },
  ressalva: { badge: 'bg-amber-50 text-amber-900 ring-amber-200', text: 'text-amber-800' },
  bloqueado: { badge: 'bg-rose-50 text-rose-800 ring-rose-200', text: 'text-rose-700' },
  falta_integracao: { badge: 'bg-yellow-50 text-yellow-900 ring-yellow-200', text: 'text-yellow-800' },
  sem_cadastro: { badge: 'bg-rose-50 text-rose-800 ring-rose-200', text: 'text-rose-700' },
};

/** A marca com o texto ao lado (o motivo, ou o rótulo quando não há motivo), cortada com reticências. */
export function MarkBadge({ mark, reason, className = '' }: { mark: PresenceMark; reason?: string; className?: string }) {
  const text = reason || MARK_LABEL[mark];
  return (
    <span
      title={`${MARK_LABEL[mark]}${reason ? `: ${reason}` : ''}`}
      className={`inline-block truncate rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${MARK_TONE[mark].badge} ${className}`}
    >
      <span aria-hidden>{MARK_EMOJI[mark]} </span>
      <span className="sr-only">{MARK_LABEL[mark]}: </span>
      {text}
    </span>
  );
}

/** Só o emoji, com o rótulo para leitor de tela e no título. */
export function MarkEmoji({ mark }: { mark: PresenceMark }) {
  return (
    <span
      title={MARK_LABEL[mark]}
      className={`inline-grid h-6 min-w-7 place-items-center rounded-md px-1 text-sm ring-1 ring-inset ${MARK_TONE[mark].badge}`}
    >
      <span aria-hidden>{MARK_EMOJI[mark]}</span>
      <span className="sr-only">{MARK_LABEL[mark]}</span>
    </span>
  );
}

export const HandBadge = () => (
  <span className="whitespace-nowrap rounded-md bg-orange-100 px-1.5 py-0.5 text-[11px] font-bold text-orange-900">{HAND} à mão</span>
);

/** Diálogo modal no padrão do sistema (`<dialog>` com foco preso; Esc fecha). */
export function PresenceDialog({
  title,
  eyebrow,
  onClose,
  children,
  footer,
  wide = false,
}: {
  title: string;
  eyebrow?: string;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
      className={`m-auto max-h-[92vh] ${wide ? 'w-[min(95vw,40rem)]' : 'w-[min(95vw,30rem)]'} overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 shadow-xl backdrop:bg-slate-900/55`}
    >
      <div className="flex max-h-[92vh] flex-col">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0">
            {eyebrow && <p className="eyebrow">{eyebrow}</p>}
            <h2 id={titleId} className="mt-0.5 text-base font-bold text-slate-900">
              {title}
            </h2>
          </div>
          <button type="button" className="button-ghost shrink-0 px-2" onClick={onClose} aria-label="Fechar a janela">
            <X size={16} aria-hidden />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-auto px-5 py-4 text-sm text-slate-700">{children}</div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 px-5 py-3">{footer}</div>
      </div>
    </dialog>
  );
}

const menuItem =
  'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none';

/** O ⋯ da linha: abre um menu pequeno; fecha com Esc, clique fora ou ao escolher. */
export function RowMenu({ label, items }: { label: string; items: { label: string; onSelect: () => void; danger?: boolean }[] }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        button.current?.focus();
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const all = [...(root.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
        const at = all.indexOf(document.activeElement as HTMLButtonElement);
        const next = all[(at + (event.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length];
        next?.focus();
        event.preventDefault();
      }
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        className="grid h-7 w-7 place-items-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen(value => !value)}
      >
        <MoreHorizontal size={16} aria-hidden />
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={label}
          className="absolute right-0 z-40 mt-1 w-[min(15rem,calc(100vw-2rem))] rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
        >
          {items.map(item => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className={`${menuItem} ${item.danger ? 'text-danger' : ''}`}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** "Trocar a marca à mão" (regra 7): escolha entre as marcas e motivo obrigatório. Avisa quando a troca libera quem
 * o portal não libera, que é o que faz sair o e-mail para a responsável de SST na cópia. */
export function ManualMarkDialog({
  entry,
  onApply,
  onClose,
}: {
  entry: PresenceEntry;
  onApply: (mark: PresenceMark, reason: string) => void;
  onClose: () => void;
}) {
  const [mark, setMark] = useState<PresenceMark | null>(entry.manual?.mark ?? null);
  const [reason, setReason] = useState(entry.manual?.reason ?? '');
  const reasonId = useId();
  const valid = !!mark && mark !== entry.portalMark && reason.trim().length > 0;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (valid && mark) onApply(mark, reason.trim());
  };
  const formId = useId();
  return (
    <PresenceDialog
      title={`Trocar a marca de ${entry.name} à mão`}
      eyebrow="Lista de presença"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="button-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" form={formId} className="button" disabled={!valid}>
            Trocar a marca
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-3">
        <p>
          Marca do portal:{' '}
          <MarkBadge mark={entry.portalMark} reason={entry.portalReason} className="max-w-full whitespace-normal align-middle" />
        </p>
        <fieldset>
          <legend className="mb-1.5 text-xs font-semibold text-slate-500">Marca na lista</legend>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {MANUAL_MARKS.map(option => {
              const same = option === entry.portalMark;
              return (
                <label
                  key={option}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 ${mark === option ? 'border-primary bg-primary-soft' : 'border-slate-200'} ${same ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
                >
                  <input
                    type="radio"
                    name="presence-manual-mark"
                    value={option}
                    checked={mark === option}
                    disabled={same}
                    onChange={() => setMark(option)}
                    className="accent-brand-600"
                  />
                  <span aria-hidden>{MARK_EMOJI[option]}</span>
                  <span>
                    {MARK_LABEL[option]}
                    {same && <span className="block text-[11px] text-slate-500">é a marca do portal</span>}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
        <label htmlFor={reasonId} className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-500">Motivo (obrigatório)</span>
          <textarea
            id={reasonId}
            className="field min-h-20"
            required
            maxLength={PRESENCE_LIMITS.reason}
            placeholder="por exemplo: certificado entregue hoje à TST"
            value={reason}
            onChange={event => setReason(event.target.value)}
          />
          <span className="mt-0.5 block text-right text-[11px] tabular-nums text-slate-400">
            {reason.length}/{PRESENCE_LIMITS.reason}
          </span>
        </label>
        {mark && isCleared(mark) && !isCleared(entry.portalMark) && (
          <Callout tone="warning">
            Esta troca libera quem o portal não libera. Ao copiar a lista, a responsável de SST recebe um e-mail com a troca e o motivo.
          </Callout>
        )}
        <p className="text-xs text-slate-500">
          A linha fica com {HAND}, a marca do portal fica guardada ao lado e o {HAND} vai na mensagem do grupo.
        </p>
      </form>
    </PresenceDialog>
  );
}

/** Copia o texto. Depois de um `await` o Safari do iPhone pode recusar `clipboard.writeText`; aí vale a seleção do
 * campo com `execCommand`, que roda no gesto do botão. */
export async function copyText(text: string, field?: HTMLTextAreaElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    if (!field) return false;
    field.focus();
    field.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    }
  }
}

/** A mensagem do grupo: a prévia ("Ver a mensagem") ou a pronta, depois de "Copiar a mensagem". */
export function MessageDialog({
  mode,
  message,
  notes,
  onClose,
  onCopyRequest,
  copyBusy = false,
}: {
  mode: 'preview' | 'ready';
  message: string;
  /** Avisos acima do texto (e-mail enviado, Folha do dia preenchida, prévia). */
  notes: ReactNode;
  onClose: () => void;
  /** Na prévia, o botão verde que copia de verdade (grava a cópia no servidor). */
  onCopyRequest?: () => void;
  copyBusy?: boolean;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState(false);
  const [canShare] = useState(() => typeof navigator !== 'undefined' && typeof navigator.share === 'function');
  const copy = async () => setCopied(await copyText(message, field.current));
  const share = async () => {
    try {
      await navigator.share({ text: message });
    } catch {
      // Cancelar o compartilhamento não é erro.
    }
  };
  return (
    <PresenceDialog
      title={mode === 'ready' ? 'Mensagem pronta' : 'Prévia da mensagem'}
      eyebrow="Lista de presença"
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className="button-ghost" onClick={onClose}>
            Fechar
          </button>
          {mode === 'ready' ? (
            <>
              {canShare && (
                <button type="button" className="button-ghost" onClick={share}>
                  <Share2 size={15} aria-hidden />
                  Compartilhar
                </button>
              )}
              <button type="button" className={GREEN_BUTTON} onClick={copy}>
                {copied ? <ClipboardCheck size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
                {copied ? 'Copiada' : 'Copiar'}
              </button>
            </>
          ) : (
            onCopyRequest && (
              <button type="button" className={GREEN_BUTTON} onClick={onCopyRequest} disabled={copyBusy}>
                <Copy size={15} aria-hidden />
                {copyBusy ? 'Copiando…' : 'Copiar a mensagem'}
              </button>
            )
          )}
        </>
      }
    >
      {notes}
      <label className="block">
        <span className="sr-only">Texto da mensagem</span>
        <textarea
          ref={field}
          readOnly
          value={message}
          rows={14}
          className="field resize-y whitespace-pre-wrap text-[13px] leading-5"
          onFocus={event => event.currentTarget.select()}
        />
      </label>
      <p aria-live="polite" className="text-xs text-slate-500">
        {copied ? 'Mensagem copiada. Cole no grupo da obra.' : null}
      </p>
    </PresenceDialog>
  );
}

/** O botão verde do modelo ("Copiar a mensagem"), com o verde escuro que passa no contraste com texto branco. */
export const GREEN_BUTTON =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-800 active:translate-y-px disabled:cursor-wait disabled:opacity-50';

/** Empresa e Função em lista suspensa com digitação livre (12/12/2026, pedido do usuário: "faça o mesmo no
 * histograma", depois do Serviço e do Empreiteiro da produtividade). */
export const COMPANY_TEXTS: NameComboTexts = {
  list: 'Empresas da obra',
  show: 'Mostrar as empresas',
  hide: 'Fechar a lista de empresas',
  title: 'Empresas do cadastro da obra, do portal e da lista',
  isNew: name => `Usar “${name}” como empresa nova`,
  empty: 'Nenhuma empresa na obra ainda: digite o nome da empresa.',
  hint: 'Não está na lista? Digite o nome da empresa nova.',
};
export const ROLE_TEXTS: NameComboTexts = {
  list: 'Funções',
  show: 'Mostrar as funções',
  hide: 'Fechar a lista de funções',
  title: 'Funções já usadas na obra e no portal',
  isNew: name => `Usar “${name}” como função nova`,
  empty: 'Nenhuma função na obra ainda: digite a função.',
  hint: 'Não está na lista? Digite a função nova.',
};

/** "+ Avulso": quem não está no portal. Entra como ❌ sem cadastro; se o nome existe no portal, sugere marcar de lá. */
export function AvulsoForm({
  entries,
  workers,
  companies,
  roles,
  onAdd,
  onPickWorker,
  onClose,
}: {
  entries: readonly PresenceEntry[];
  workers: readonly PortalWorker[];
  /** As listas suspensas de Empresa e Função (as mesmas da linha da lista). */
  companies: readonly NameChoice[];
  roles: readonly NameChoice[];
  onAdd: (input: AvulsoInput) => void;
  onPickWorker: (worker: PortalWorker) => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState<AvulsoInput>({ name: '', company: '', role: '' });
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    nameRef.current?.focus();
    nameRef.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  const duplicate = duplicateEntry(entries, form);
  const namesakes = portalNamesakes(workers, form.name).filter(worker => !entries.some(entry => entry.workerId === worker.id));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!form.name.trim() || !form.company.trim() || duplicate) return;
    onAdd(form);
    setForm(current => ({ name: '', company: current.company, role: '' }));
    nameRef.current?.focus();
  };
  const set = (field: keyof AvulsoInput) => (event: { target: { value: string } }) =>
    setForm(current => ({ ...current, [field]: event.target.value }));
  return (
    <form
      onSubmit={submit}
      aria-label="Avulso: quem não está no portal"
      className="m-3 space-y-2 rounded-xl border border-dashed border-brand-300 bg-brand-50/60 p-3 text-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <b className="text-slate-800">Avulso: quem não está no portal</b>
        <button type="button" className="rounded-md p-1 text-slate-500 hover:bg-white" onClick={onClose} aria-label="Fechar o avulso">
          <X size={15} aria-hidden />
        </button>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="min-w-0">
          <span className="mb-1 block text-xs font-semibold text-slate-500">Nome</span>
          <input
            ref={nameRef}
            className="field py-1.5"
            required
            autoComplete="off"
            maxLength={PRESENCE_LIMITS.name}
            value={form.name}
            onChange={set('name')}
          />
        </label>
        {/* Empresa e Função com o rótulo fora do campo: dentro de um label, o clique na opção reabria a lista. */}
        <div className="min-w-0">
          <label htmlFor="presence-avulso-company" className="mb-1 block text-xs font-semibold text-slate-500">
            Empresa
          </label>
          <NameCombo
            id="presence-avulso-company"
            required
            maxLength={PRESENCE_LIMITS.company}
            value={form.company}
            choices={companies}
            texts={COMPANY_TEXTS}
            inputClassName="py-1.5"
            onChange={company => setForm(current => ({ ...current, company }))}
          />
        </div>
        <div className="min-w-0">
          <label htmlFor="presence-avulso-role" className="mb-1 block text-xs font-semibold text-slate-500">
            Função
          </label>
          <NameCombo
            id="presence-avulso-role"
            maxLength={PRESENCE_LIMITS.role}
            value={form.role}
            choices={roles}
            texts={ROLE_TEXTS}
            inputClassName="py-1.5"
            onChange={role => setForm(current => ({ ...current, role }))}
          />
        </div>
      </div>
      <p className="text-xs text-rose-700">Sem cadastro no portal: entra na lista como ❌ bloqueado.</p>
      {namesakes.map(worker => (
        <p key={worker.id} className="text-xs text-slate-600">
          {worker.name} está no portal ({worker.company}
          {worker.role ? ` · ${worker.role}` : ''}).{' '}
          <button type="button" className="text-link" onClick={() => onPickWorker(worker)}>
            Marcar do portal
          </button>
        </p>
      ))}
      {duplicate && <p className="text-xs font-semibold text-warning">{duplicate.name} já está na lista.</p>}
      <button type="submit" className="button py-1.5" disabled={!form.name.trim() || !form.company.trim() || !!duplicate}>
        Pôr na lista
      </button>
    </form>
  );
}

/** O histórico abaixo da lista: as cópias e as listas vistas no grupo pela VM, com quem está a conferir. */
export function PresenceHistory({ list }: { list: PresenceList | null }) {
  const events = presenceTimeline(list);
  if (!events.length) return null;
  return (
    <section className="panel p-4" aria-labelledby="presence-history-title">
      <h3 id="presence-history-title" className="text-sm font-bold text-slate-900">
        Histórico desta lista
      </h3>
      <ol className="mt-2 space-y-2.5">
        {events.map(event =>
          event.kind === 'copy' ? (
            <li key={`c:${event.copy.id}`} className="flex gap-2 text-sm">
              <Copy size={15} aria-hidden className="mt-0.5 shrink-0 text-slate-400" />
              <div className="min-w-0 flex-1">
                <p className="text-slate-700">
                  {copyLine(event.copy)} <span className="text-xs text-slate-400">· {event.copy.code}</span>
                </p>
                <details className="mt-0.5">
                  <summary className="cursor-pointer text-xs font-semibold text-primary">Ver o texto copiado</summary>
                  <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-2 font-sans text-xs text-slate-700">
                    {event.copy.message}
                  </pre>
                </details>
              </div>
            </li>
          ) : (
            <li key={`g:${event.post.id}`} className="flex gap-2 text-sm">
              <MessageCircle size={15} aria-hidden className="mt-0.5 shrink-0 text-slate-400" />
              <div className="min-w-0 flex-1">
                <p className={event.post.flags.length ? 'font-semibold text-rose-800' : 'text-slate-700'}>{postLine(event.post)}</p>
                {event.post.flags.length > 0 && (
                  <ul className="mt-1 space-y-1">
                    {event.post.flags.map(flag => {
                      const line = flagLine(flag);
                      return (
                        <li key={flag.key} className="rounded-md bg-rose-50/70 px-2 py-1 text-xs text-slate-700">
                          <b className="text-slate-900">{line.who}</b>: {line.shown}; vale {line.expected}
                          {line.note ? ` · ${line.note}` : ''}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </li>
          ),
        )}
      </ol>
    </section>
  );
}
