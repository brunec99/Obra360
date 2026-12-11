'use client';

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link2, RefreshCw, Search, Unlink, UserPlus } from 'lucide-react';
import type { Command } from '@/application/use-cases/commands';
import { contractorKey, formatCnpj, type CompanyLinkRow, type HubContractor, type WorkContractorsResponse } from '@/domain/hub-contractors';
import { Callout } from '@/modules/planejamento/ui';
import { Drawer } from '@/modules/layout/drawer';
import { useToast } from '@/modules/layout/toast';
import { useConfirm } from '@/modules/layout/confirm';
import { formatTimestamp } from '@/shared/format';
import {
  activeWorkersLabel,
  hubFlagsLabel,
  hubPortalView,
  linkedLabel,
  linkedManyLabel,
  linkSuggestionsLabel,
  openNcsLabel,
  pickerChoices,
  PORTAL_ANCHOR,
  preselectedChoice,
  REGISTER_TEAM,
  registerPlan,
  suggestionsLabel,
  type HubPortalView,
} from './hub-contractors-view';
import { useWorkContractors } from './use-work-contractors';

/** Empreiteiros ligados ao portal do Hub, dentro de "Empreiteiros e equipes" (10/12/2026, etapa 2 da proposta "NCs
 * da FVS na semana do curto prazo", modelo aprovado pelo usuário em 10/12/2026). Cada empresa do cadastro da obra
 * pode ser ligada ao empreiteiro do cadastro único do Hub (o mesmo da FVS e do portal do SST, com CNPJ), e é por essa
 * ligação que as NCs da FVS chegam à empresa certa no curto prazo.
 *
 * Peças: a faixa "Portal do Hub" (contagem, sugestões em lote com "Desfazer", filtro "Só não ligados", "Reler"), a
 * situação de cada empresa na linha dela, a janela de escolha ("Ligar ao portal…" / "Trocar") e a lista dos
 * empreiteiros que estão no portal e não no cadastro ("Cadastrar na obra"). Liga quem edita a seção (Consulta só
 * vê); a leitura do portal é do servidor e só começa quando a faixa aparece na tela. */

type Companies = readonly { key: string; company: string }[];
type Execute = (command: Command) => Promise<string>;
interface PickTarget {
  company: string;
  /** Ao trocar: o empreiteiro ligado agora. */
  currentHubId?: string;
}

const messageOf = (cause: unknown) => (cause instanceof Error && cause.message ? cause.message : 'Falha na comunicação com o servidor.');

/** O estado e as ações da ligação; `WorkResources` chama antes de saber se o planejamento carregou. */
export function useHubPortal(workId: string) {
  const remote = useWorkContractors(workId);
  const { toast } = useToast();
  const confirm = useConfirm();
  // O que está gravando agora: a chave da empresa, o id do Hub ("Cadastrar na obra") ou "lote". Uma gravação por vez.
  const [working, setWorking] = useState<string>();
  const [picking, setPicking] = useState<PickTarget>();
  const [onlyUnlinked, setOnlyUnlinked] = useState(false);

  const viewOf = (companies: Companies): HubPortalView | undefined =>
    remote.state.status === 'ready' ? hubPortalView(remote.state.data, companies) : undefined;

  /** Liga uma empresa; devolve a mensagem de erro (vazia quando ligou). A janela mostra o erro nela mesma. */
  const link = async (company: string, contractor: HubContractor, toastError = true) => {
    setWorking(contractorKey(company));
    try {
      await remote.send({ type: 'link_contractor', workId, company, hubId: contractor.hubId });
      toast({
        title: `${company} ligado ao portal.`,
        description: [contractor.name, formatCnpj(contractor.cnpj)].filter(Boolean).join(' · '),
        tone: 'success',
      });
      return '';
    } catch (cause) {
      const message = messageOf(cause);
      if (toastError) toast({ title: 'Não foi possível ligar ao portal.', description: message, tone: 'danger' });
      return message;
    } finally {
      setWorking(undefined);
    }
  };

  const undoMany = async (pairs: readonly { company: string }[]) => {
    setWorking('lote');
    try {
      for (const pair of pairs) await remote.send({ type: 'unlink_contractor', workId, company: pair.company });
      toast({ title: 'Ligações desfeitas.', tone: 'info' });
    } catch (cause) {
      toast({ title: 'Não foi possível desfazer todas as ligações.', description: messageOf(cause), tone: 'danger' });
    } finally {
      setWorking(undefined);
    }
  };

  /** "Ligar as N sugestões": um comando só; o aviso traz "Desfazer", que desliga uma a uma. */
  const linkSuggestions = async (view: HubPortalView) => {
    const pairs = view.suggestions;
    if (!pairs.length || working) return;
    setWorking('lote');
    try {
      await remote.send({ type: 'link_contractors', workId, links: pairs });
      toast({
        title: linkedManyLabel(pairs.length),
        description: 'Confira a razão social e o CNPJ na linha de cada empresa.',
        tone: 'success',
        action: { label: 'Desfazer', onClick: () => void undoMany(pairs) },
      });
    } catch (cause) {
      toast({ title: 'Não foi possível ligar as sugestões.', description: messageOf(cause), tone: 'danger' });
    } finally {
      setWorking(undefined);
    }
  };

  const unlink = async (company: string) => {
    if (working) return;
    const ok = await confirm({
      title: `Desligar ${company} do portal?`,
      description:
        'O cadastro da obra não muda. No curto prazo, as NCs da FVS deste empreiteiro voltam a ser reconhecidas só pelo nome, até uma nova ligação.',
      confirmLabel: 'Desligar',
      tone: 'danger',
    });
    if (!ok) return;
    setWorking(contractorKey(company));
    try {
      await remote.send({ type: 'unlink_contractor', workId, company });
      toast({ title: `${company} desligado do portal.`, tone: 'success' });
    } catch (cause) {
      toast({ title: 'Não foi possível desligar.', description: messageOf(cause), tone: 'danger' });
    } finally {
      setWorking(undefined);
    }
  };

  /** "Cadastrar na obra": cria o empreiteiro com a razão social do portal e a equipe "Geral", e só depois liga. O
   * comando do planejamento só resolve quando o servidor gravou a equipe, e o servidor recusa ligar empresa fora do
   * cadastro: a ordem garante a ligação. Se a ligação falhar, o empreiteiro fica cadastrado e o aviso diz o que fazer. */
  const register = async (contractor: HubContractor, companies: Companies, execute: Execute) => {
    if (working) return;
    const plan = registerPlan(contractor, companies);
    if ('error' in plan) {
      toast({ title: 'Não foi possível cadastrar o empreiteiro.', description: plan.error, tone: 'danger' });
      return;
    }
    setWorking(contractor.hubId);
    try {
      try {
        await execute({ type: 'create_team', workId, company: plan.company, ...REGISTER_TEAM });
      } catch (cause) {
        toast({ title: 'Não foi possível cadastrar o empreiteiro.', description: messageOf(cause), tone: 'danger' });
        return;
      }
      try {
        await remote.send({ type: 'link_contractor', workId, company: plan.company, hubId: contractor.hubId });
        toast({
          title: `${plan.company} cadastrado na obra e ligado ao portal.`,
          description: `Com a equipe "${REGISTER_TEAM.name}", de capacidade ${REGISTER_TEAM.weeklyCapacity} por semana; ajuste na lista.`,
          tone: 'success',
        });
      } catch (cause) {
        toast({
          title: `${plan.company} foi cadastrado, mas a ligação ao portal falhou.`,
          description: `${messageOf(cause)} Use "Ligar ao portal…" na linha dele.`,
          tone: 'danger',
        });
      }
    } finally {
      setWorking(undefined);
    }
  };

  const reread = async () => {
    try {
      await remote.reread();
    } catch (cause) {
      toast({ title: 'Não foi possível reler o portal do Hub.', description: messageOf(cause), tone: 'danger' });
    }
  };

  return {
    observe: remote.observe,
    state: remote.state,
    rereading: remote.rereading,
    working,
    picking,
    onlyUnlinked,
    setOnlyUnlinked,
    openPicker: setPicking,
    closePicker: () => setPicking(undefined),
    viewOf,
    link,
    linkSuggestions,
    unlink,
    register,
    reread,
  };
}
export type HubPortal = ReturnType<typeof useHubPortal>;

// ─── Peças visuais ──────────────────────────────────────────────────────────────

type SealTone = 'ok' | 'warn' | 'muted' | 'info';
const SEAL: Record<SealTone, string> = {
  ok: 'border-success-ring bg-success-soft text-emerald-700',
  warn: 'border-warning-ring bg-warning-soft text-warning',
  muted: 'border-slate-200 bg-slate-100 text-slate-600',
  info: 'border-primary-ring bg-primary-soft text-primary-ink',
};
function Seal({ tone, children, title }: { tone: SealTone; children: ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className={`inline-flex h-5 max-w-full shrink-0 items-center gap-1 rounded-full border px-2 text-[11px] font-bold ${SEAL[tone]}`}
    >
      <span className="truncate">{children}</span>
    </span>
  );
}

/** CNPJ, NCs abertas (em destaque quando há), colaboradores e as marcas do Hub (inativo, sem vínculo com a obra),
 * separados por ponto. */
function Facts({ contractor, cnpj, extra }: { contractor?: HubContractor; cnpj?: string | null; extra?: string }) {
  const parts = [
    { text: extra ?? '', alert: false },
    { text: formatCnpj(cnpj ?? contractor?.cnpj), alert: false },
    { text: openNcsLabel(contractor?.openNcs), alert: !!contractor?.openNcs },
    { text: activeWorkersLabel(contractor?.activeWorkers), alert: false },
    { text: hubFlagsLabel(contractor), alert: !!contractor?.unlinked },
  ].filter(part => part.text);
  if (!parts.length) return null;
  return (
    <p className="mt-0.5 flex flex-wrap gap-x-2 text-[11px] text-slate-500 tabular-nums">
      {parts.map(part => (
        <span key={part.text} className={part.alert ? 'font-semibold text-warning' : undefined}>
          {part.text}
        </span>
      ))}
    </p>
  );
}

function RereadButton({ portal, readAt }: { portal: HubPortal; readAt?: string }) {
  return (
    <button
      type="button"
      className="button-ghost min-h-10 px-2.5 text-xs"
      onClick={() => void portal.reread()}
      disabled={portal.rereading}
      title={readAt ? `Lido do portal em ${formatTimestamp(readAt)}` : undefined}
    >
      <RefreshCw size={14} className={portal.rereading ? 'animate-spin' : ''} aria-hidden />
      {portal.rereading ? 'Relendo…' : 'Reler'}
      <span className="sr-only"> os empreiteiros do portal do Hub</span>
    </button>
  );
}

const Label = () => <span className="font-bold text-slate-800">Portal do Hub:</span>;

/** A faixa no topo da lista. É também a âncora (`#portal-hub`) que o painel de NCs do curto prazo usa: a página é
 * desenhada no cliente, então a rolagem até ela acontece quando ela aparece. */
export function HubPortalBand({ portal, view, editable }: { portal: HubPortal; view?: HubPortalView; editable: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const { observe } = portal;
  useEffect(() => {
    observe(box.current);
    if (window.location.hash === `#${PORTAL_ANCHOR}`) box.current?.scrollIntoView({ block: 'start' });
  }, [observe]);
  const { state } = portal;
  const busy = !!portal.working;
  let content: ReactNode;
  if (state.status === 'idle' || state.status === 'loading') {
    content = (
      <div className="flex min-h-10 items-center gap-3" role="status" aria-label="Lendo o portal do Hub">
        <Label />
        <span className="skeleton h-3 w-48 max-w-full" aria-hidden />
      </div>
    );
  } else if (state.status === 'error') {
    content = (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="min-w-0 flex-1 text-slate-600" role="alert">
          <Label /> não foi possível ler as ligações. {state.message}
        </p>
        <RereadButton portal={portal} />
      </div>
    );
  } else if (!view || !view.linkable) {
    content = (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1">
          <p className="text-slate-600">
            <Label /> <span className="text-amber-800">{view?.notice}</span>
          </p>
          {!!view?.counts.linked && (
            <p className="mt-0.5 text-xs text-slate-500">As ligações já gravadas aparecem na lista, sem as ações, até o portal voltar.</p>
          )}
        </div>
        {state.data.available && <RereadButton portal={portal} />}
      </div>
    );
  } else {
    const { counts } = view;
    const readAt = state.data.hub.status === 'ok' ? state.data.hub.readAt : undefined;
    content = (
      <>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
            <p className="text-slate-600">
              <Label />{' '}
              {counts.companies ? (
                <strong className="font-semibold tabular-nums text-slate-800">{linkedLabel(counts)}</strong>
              ) : (
                'nenhum empreiteiro para ligar'
              )}
            </p>
            {counts.companies > 0 && (
              <div
                className="h-1.5 w-28 overflow-hidden rounded-full bg-slate-200"
                role="progressbar"
                aria-label="Empreiteiros ligados ao portal"
                aria-valuenow={view.percent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div className="h-full rounded-full bg-success transition-all" style={{ width: `${view.percent}%` }} />
              </div>
            )}
            {counts.suggested > 0 && <Seal tone="warn">{suggestionsLabel(counts.suggested)}</Seal>}
            {editable && counts.suggested > 0 && (
              <button
                type="button"
                className="button-secondary min-h-10 px-3 text-xs"
                disabled={busy}
                onClick={() => void portal.linkSuggestions(view)}
              >
                <Link2 size={14} aria-hidden />
                {portal.working === 'lote' ? 'Ligando…' : linkSuggestionsLabel(counts.suggested)}
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 sm:ml-auto">
            <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-xs font-semibold text-slate-600">
              <input
                type="checkbox"
                className="accent-primary"
                checked={portal.onlyUnlinked}
                onChange={e => portal.setOnlyUnlinked(e.target.checked)}
              />
              Só não ligados
            </label>
            <RereadButton portal={portal} readAt={readAt} />
          </div>
        </div>
        {view.emptyHub && <p className="mt-1 text-xs text-slate-500">O portal ainda não tem empreiteiros nesta obra.</p>}
      </>
    );
  }
  return (
    <div
      id={PORTAL_ANCHOR}
      ref={box}
      data-tour="obra-config-portal"
      role="region"
      aria-label="Portal do Hub"
      className="scroll-mt-24 border-b border-slate-100 bg-slate-50/70 px-4 py-2 text-sm"
    >
      {content}
    </div>
  );
}

/** Largura da coluna "Portal do Hub" em tela larga; abaixo de `lg` ela desce para baixo do nome. */
const COLUMN = 'lg:w-[24rem] lg:shrink-0';

/** O cabeçalho da coluna, só em tela larga (no celular a coluna desce e a faixa já diz do que se trata). */
export function HubColumnHeader() {
  return (
    <div
      aria-hidden
      className="hidden items-center border-b border-slate-100 py-2 pl-4 text-[11px] font-bold tracking-wider text-slate-400 uppercase lg:flex"
    >
      <span className="flex-1 pl-7">Empreiteiro</span>
      <span className={COLUMN}>Portal do Hub</span>
    </div>
  );
}

/** A situação de uma empresa na linha dela (A1), com as ações para quem edita. Sem o portal lido, só a ligação já
 * gravada, sem ações. */
export function HubCompanyCell({
  portal,
  view,
  row,
  editable,
}: {
  portal: HubPortal;
  view: HubPortalView;
  row?: CompanyLinkRow;
  editable: boolean;
}) {
  const placeholder = <div aria-hidden className={`hidden lg:block ${COLUMN}`} />;
  if (!row || (!view.linkable && row.state !== 'linked')) return placeholder;
  const actions = editable && view.linkable;
  const busy = !!portal.working;
  const mine = portal.working === row.companyKey;
  const company = <span className="sr-only"> {row.company}</span>;
  let info: ReactNode;
  let buttons: ReactNode = null;
  if (row.state === 'own') {
    info = <p className="text-xs text-slate-400">Própria · não se liga ao portal</p>;
  } else if (row.state === 'linked') {
    const name = row.hub?.name ?? row.link?.hubName ?? '';
    info = (
      <>
        <p className="flex min-w-0 items-center gap-2">
          <Seal tone="ok">Ligado</Seal>
          <span className="min-w-0 break-words text-xs font-semibold text-slate-700 lg:truncate" title={name}>
            {name}
          </span>
        </p>
        <Facts contractor={row.hub} cnpj={row.hub?.cnpj ?? row.link?.cnpj} />
      </>
    );
    if (actions)
      buttons = (
        <>
          <button
            type="button"
            className="button-ghost min-h-10 px-2.5 text-xs"
            disabled={busy}
            aria-haspopup="dialog"
            onClick={() => portal.openPicker({ company: row.company, currentHubId: row.link?.hubId })}
          >
            Trocar
            {company}
          </button>
          <button
            type="button"
            className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-slate-500 hover:bg-danger-soft hover:text-danger disabled:cursor-not-allowed disabled:opacity-35"
            disabled={busy}
            onClick={() => void portal.unlink(row.company)}
          >
            <Unlink size={13} aria-hidden />
            {mine ? 'Desligando…' : 'Desligar'}
            {company}
          </button>
        </>
      );
  } else if (row.state === 'suggested' && row.hub) {
    const hub = row.hub;
    info = (
      <>
        <p className="flex min-w-0 items-center gap-2">
          <Seal tone="warn">Sugestão</Seal>
          <span className="min-w-0 break-words text-xs font-semibold text-slate-700 lg:truncate" title={hub.name}>
            {hub.name}
          </span>
        </p>
        <Facts contractor={hub} extra="pelo nome" />
      </>
    );
    if (actions)
      buttons = (
        <>
          <button
            type="button"
            className="button-secondary min-h-10 px-2.5 text-xs"
            disabled={busy}
            onClick={() => void portal.link(row.company, hub)}
          >
            <Link2 size={13} aria-hidden />
            {mine ? 'Ligando…' : 'Ligar'}
            {company}
          </button>
          <button
            type="button"
            className="button-ghost min-h-10 px-2.5 text-xs"
            disabled={busy}
            aria-haspopup="dialog"
            onClick={() => portal.openPicker({ company: row.company })}
          >
            Outro…
            <span className="sr-only"> empreiteiro do portal para {row.company}</span>
          </button>
        </>
      );
  } else {
    info = (
      <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <Seal tone="muted">Não ligado</Seal>
        {row.ambiguous && <span className="text-[11px] text-warning">vários nomes parecidos no portal · escolha</span>}
      </p>
    );
    if (actions)
      buttons = (
        <button
          type="button"
          className="button-ghost min-h-10 px-2.5 text-xs"
          disabled={busy}
          aria-haspopup="dialog"
          onClick={() => portal.openPicker({ company: row.company })}
        >
          <Link2 size={13} aria-hidden />
          Ligar ao portal…
          {company}
        </button>
      );
  }
  return (
    <div
      role="group"
      aria-label={`Portal do Hub: ${row.company}`}
      className={`flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 px-4 pb-3 pl-11 lg:py-2 lg:pr-4 lg:pl-0 ${COLUMN}`}
    >
      <div className="min-w-0 flex-1">{info}</div>
      {buttons && <div className="flex shrink-0 items-center gap-1">{buttons}</div>}
    </div>
  );
}

/** "No portal desta obra, sem cadastro aqui" (A6), abaixo da lista. */
export function HubOnlyList({
  portal,
  view,
  editable,
  companies,
  execute,
}: {
  portal: HubPortal;
  view?: HubPortalView;
  editable: boolean;
  companies: Companies;
  execute: Execute;
}) {
  const titleId = useId();
  if (!view?.linkable || !view.hubOnly.length) return null;
  const busy = !!portal.working;
  return (
    <section className="border-t border-slate-100 bg-slate-50/60 px-4 py-3" aria-labelledby={titleId}>
      <h4 id={titleId} className="text-xs font-bold text-slate-700">
        No portal desta obra, sem cadastro aqui · {view.hubOnly.length}
      </h4>
      <p className="mt-0.5 text-xs text-slate-500">
        Empreiteiros que a FVS e o portal do SST têm nesta obra e que não estão em &quot;Empreiteiros e equipes&quot;.
      </p>
      <ul className="mt-1 divide-y divide-slate-100">
        {view.hubOnly.map(contractor => (
          <li key={contractor.hubId} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-800">{contractor.name}</p>
              <Facts contractor={contractor} />
            </div>
            {editable && (
              <button
                type="button"
                className="button-ghost min-h-10 px-2.5 text-xs"
                disabled={busy}
                onClick={() => void portal.register(contractor, companies, execute)}
              >
                <UserPlus size={14} aria-hidden />
                {portal.working === contractor.hubId ? 'Cadastrando…' : 'Cadastrar na obra'}
                <span className="sr-only"> {contractor.name}</span>
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A janela "Ligar ao portal…" / "Trocar" (A3). */
export function HubPicker({ portal, view, editable }: { portal: HubPortal; view?: HubPortalView; editable: boolean }) {
  const target = portal.picking;
  const data = portal.state.status === 'ready' ? portal.state.data : undefined;
  const open = !!target && !!data && !!view?.linkable && editable;
  return (
    <Drawer
      open={open}
      onClose={() => {
        if (!portal.working) portal.closePicker();
      }}
      title={target ? (target.currentHubId ? `Trocar a ligação de ${target.company}` : `Ligar ${target.company} ao portal`) : ''}
      description="Empreiteiros do portal do Hub nesta obra, com o CNPJ do cadastro único. Os de nome parecido vêm primeiro; os já ligados a outra empresa não podem ser escolhidos."
    >
      {open && target && data && view && <PickerForm key={target.company} portal={portal} view={view} data={data} target={target} />}
    </Drawer>
  );
}

function PickerForm({
  portal,
  view,
  data,
  target,
}: {
  portal: HubPortal;
  view: HubPortalView;
  data: WorkContractorsResponse;
  target: PickTarget;
}) {
  const name = useId();
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(() => preselectedChoice(pickerChoices(view, data, target.company, ''), target.currentHubId));
  const [error, setError] = useState('');
  const choices = pickerChoices(view, data, target.company, search);
  const contractors = data.hub.status === 'ok' ? data.hub.contractors : [];
  const chosen = contractors.find(c => c.hubId === selected);
  const busy = !!portal.working;
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!chosen || chosen.hubId === target.currentHubId || busy) return;
    setError('');
    const message = await portal.link(target.company, chosen, false);
    if (message) setError(message);
    else portal.closePicker();
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <label className="relative block">
        <span className="sr-only">Buscar por nome ou CNPJ</span>
        <Search className="pointer-events-none absolute top-3 left-3 text-slate-400" size={16} aria-hidden />
        <input
          type="search"
          className="field min-h-10 pl-9"
          placeholder="Buscar por nome ou CNPJ"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      </label>
      <fieldset disabled={busy} className="space-y-2">
        <legend className="sr-only">Empreiteiros do portal nesta obra</legend>
        {choices.length === 0 ? (
          <p className="py-2 text-sm text-slate-500">
            {contractors.length ? 'Nenhum empreiteiro do portal com esse nome ou CNPJ.' : 'O portal ainda não tem empreiteiros nesta obra.'}
          </p>
        ) : (
          choices.map(({ contractor, similar, takenBy }) => {
            const checked = selected === contractor.hubId;
            const current = contractor.hubId === target.currentHubId;
            return (
              <label
                key={contractor.hubId}
                className={`flex gap-3 rounded-lg border p-3 ${checked ? 'border-primary bg-primary-soft' : 'border-slate-200 bg-white'} ${
                  takenBy ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:border-brand-300'
                }`}
              >
                <input
                  type="radio"
                  name={name}
                  value={contractor.hubId}
                  className="accent-primary mt-1"
                  checked={checked}
                  disabled={!!takenBy}
                  onChange={() => setSelected(contractor.hubId)}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-semibold text-slate-800">{contractor.name}</span>
                    {similar && <Seal tone="info">nome parecido</Seal>}
                    {current && <Seal tone="ok">ligado agora</Seal>}
                    {takenBy && (
                      <Seal tone="muted" title={`Já ligado a ${takenBy}`}>
                        já ligado a {takenBy}
                      </Seal>
                    )}
                  </span>
                  <Facts contractor={contractor} />
                </span>
              </label>
            );
          })
        )}
      </fieldset>
      {chosen && chosen.hubId !== target.currentHubId && (
        <p className="text-xs text-slate-500">
          {target.company} → <strong className="font-semibold text-slate-700">{chosen.name}</strong>
        </p>
      )}
      {error && (
        <Callout tone="danger" role="alert">
          {error}
        </Callout>
      )}
      <div className="flex flex-wrap gap-2">
        <button className="button min-h-10" type="submit" disabled={busy || !chosen || chosen.hubId === target.currentHubId}>
          <Link2 size={15} aria-hidden />
          {busy ? 'Ligando…' : 'Ligar'}
        </button>
        <button className="button-ghost min-h-10" type="button" onClick={portal.closePicker} disabled={busy}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
