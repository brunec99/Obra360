'use client';
import Link from 'next/link';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Lock } from 'lucide-react';
import type { LocalDate } from '@/domain/long-term-plan';
import { PENDING_LIMITS, PENDING_TAG_NAMES, type PendingPerson } from '@/domain/pending-board';
import { PURCHASE_TAG_LABELS, purchaseCardTitle, type PurchaseRow } from '@/domain/purchases';
import { useToast } from '@/modules/layout/toast';
import { PENDING_CHANGED_EVENT, errorText, sendPendingCommand } from '@/modules/pendencias/api';
import { Modal, TagChip, pendingPath } from '@/modules/pendencias/parts';
import { sortPeople } from '@/modules/pendencias/pending-view';
import { Field } from '@/modules/planejamento/forms';
import { Callout } from '@/modules/planejamento/ui';
import { formatDate } from '@/shared/format';

/** "Criar card da compra" (central de compras, fase 1, 09/12/2026, Tela 4 e regra 11 do modelo): o formulário do
 * Quadro de Restrições já preenchido pela compra prevista. Título "Comprar: pacote · serviço", etiqueta e pacote do
 * pacote de compra, origem Longo prazo no serviço, lead time da ligação, entrega e "começar até" calculados pela
 * Linha de Balanço (regra 6): tudo travado, porque muda junto com a Linha de Balanço, não aqui. Só o responsável
 * fica para escolher (pessoas com a obra, `people[workId]` da rota), e a descrição é opcional. Grava pelo mesmo
 * comando do quadro (`create_card`): o card entra na aba 1.4 da obra, no painel do bloco e no histórico, e o
 * responsável recebe o e-mail de sempre. Em seguida avisa a janela (`PENDING_CHANGED_EVENT`) e quem abriu relê a aba.
 *
 * O lead time fica travado de propósito: se fosse editável, "começar até" deixaria de ser o da compra (calculado no
 * calendário da obra) e a linha da aba e o card divergiriam. Quem quer outro lead time ajusta na ligação, em
 * "Ligar serviços". Título e descrição ficam livres, como no quadro. */
export function PurchaseCardDialog({
  row,
  people,
  today,
  onClose,
  onCreated,
}: {
  row: PurchaseRow;
  people: readonly PendingPerson[];
  today: LocalDate;
  onClose: () => void;
  /** Chamado depois do toast, com o card já gravado: quem abriu relê a lista. */
  onCreated: () => void;
}) {
  const { toast } = useToast();
  const [title, setTitle] = useState(() => purchaseCardTitle(row.packageName, row.serviceName));
  const [responsibleId, setResponsibleId] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sorted = sortPeople(people);
  const late = row.startBy < today;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const name = title.trim();
    if (!name) return setError('Escreva o título do card.');
    if (!responsibleId) return setError('Escolha o responsável.');
    setBusy(true);
    setError('');
    try {
      await sendPendingCommand(
        {
          type: 'create_card',
          workId: row.workId,
          title: name,
          tag: row.tag,
          packageId: row.packageId,
          description: description.trim() || undefined,
          origin: 'longo_prazo',
          sourceId: row.serviceId,
          sourceLabel: row.serviceName,
          dueDate: row.dueDate,
          leadTimeDays: row.leadTimeDays,
          responsibleId,
        },
        row.workId,
      );
      const who = sorted.find(p => p.id === responsibleId)?.name ?? 'O responsável';
      toast({
        title: `Card criado no Quadro de Restrições de ${row.workName}.`,
        description: `${who} recebe o e-mail. O card está em A fazer, na aba 1.4.`,
        tone: 'success',
      });
      // A tela do quadro ou o painel do bloco, se abertos em outra aba do navegador, releem (como a Claudia faz).
      window.dispatchEvent(new Event(PENDING_CHANGED_EVENT));
      onCreated();
      onClose();
    } catch (cause) {
      setError(errorText(cause, 'Não foi possível criar o card.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal onClose={onClose} labelledBy="compra-card-titulo" busy={busy}>
      <div className="space-y-4 p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="eyebrow">Quadro de Restrições · {row.workName}</p>
            <h3 id="compra-card-titulo" className="mt-1 text-base font-bold text-slate-900">
              Criar card da compra
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Entra no Quadro de Restrições de {row.workName} (aba 1.4), coluna A fazer, ligado ao serviço da Linha de Balanço.
            </p>
          </div>
          <button type="button" className="button-ghost" onClick={onClose} disabled={busy}>
            Fechar
          </button>
        </div>
        <form className="space-y-4" onSubmit={submit} noValidate>
          <fieldset disabled={busy} className="space-y-4">
            <Field label="Título">
              <input
                className="field"
                value={title}
                onChange={event => setTitle(event.target.value)}
                maxLength={PENDING_LIMITS.title}
                autoFocus
                required
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Locked label="Etiqueta" hint="vem do pacote">
                <TagChip tag={row.tag} />
                <span className="text-slate-600">
                  {PURCHASE_TAG_LABELS[row.tag]} · {PENDING_TAG_NAMES[row.tag]}
                </span>
              </Locked>
              <Locked label="Pacote de compra" hint="a ligação do serviço">
                {row.packageName}
              </Locked>
            </div>
            <Locked label="Origem" hint={`início do serviço ${formatDate(row.start)} → entrega na véspera útil`}>
              Longo prazo · {row.serviceName} ({row.workName})
            </Locked>
            <div className="grid gap-4 sm:grid-cols-2">
              <Locked label="Lead time (dias úteis)" hint={row.leadTimeOverridden ? 'ajustado na ligação do serviço' : 'padrão do pacote'}>
                {row.leadTimeDays}
              </Locked>
              <Locked label="Entrega" hint="calculada; muda com a Linha de Balanço">
                {formatDate(row.dueDate)}
              </Locked>
            </div>
            <Locked label="Começar até" hint={late ? undefined : 'entrega menos o lead time, em dias úteis no calendário da obra'}>
              <span className={late ? 'font-semibold text-rose-800' : undefined}>{formatDate(row.startBy)}</span>
              {late && (
                <span role="status" className="text-xs font-semibold text-rose-800">
                  Já passou: o card nasce atrasado.
                </span>
              )}
            </Locked>
            <Field label="Responsável" hint="pessoas com a obra liberada, como no quadro">
              <select
                className="field"
                value={responsibleId}
                onChange={event => {
                  setResponsibleId(event.target.value);
                  setError('');
                }}
                required
              >
                <option value="">Escolher…</option>
                {sorted.map(person => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                  </option>
                ))}
              </select>
            </Field>
            {sorted.length === 0 && (
              <Callout tone="warning">
                Ninguém tem esta obra liberada para ser responsável. Libere a obra em Configurações → Usuários.
              </Callout>
            )}
            <Field label="Descrição (opcional)">
              <textarea
                className="field min-h-20 resize-y"
                value={description}
                onChange={event => setDescription(event.target.value)}
                maxLength={PENDING_LIMITS.description}
                placeholder={`Primeiro bloco em ${formatDate(row.start)}.`}
              />
            </Field>
            <div className="flex flex-wrap items-center gap-2">
              <button type="submit" className="button">
                {busy ? 'Criando…' : 'Criar card'}
              </button>
              <button type="button" className="button-ghost" onClick={onClose}>
                Cancelar
              </button>
              <Link className="text-link ml-auto text-xs" href={pendingPath(row.workId)} target="_blank" rel="noreferrer">
                Abrir o quadro da obra
              </Link>
            </div>
          </fieldset>
          {error && (
            <Callout tone="danger" role="alert">
              {error}
            </Callout>
          )}
        </form>
      </div>
    </Modal>
  );
}

/** Campo travado do formulário (o mesmo desenho do "Entrega" do quadro): valor com o cadeado e a explicação curta. */
function Locked({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="text-xs font-semibold text-slate-600">
      <span className="mb-1.5 block">{label}</span>
      <p className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-sm font-normal tabular-nums text-slate-700">
        <Lock size={13} aria-hidden className="shrink-0 text-slate-400" />
        {children}
      </p>
      {hint && <span className="mt-1 block text-[11px] font-normal text-slate-500">{hint}</span>}
    </div>
  );
}
