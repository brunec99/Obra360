'use client';
import { useCallback, useEffect, useState } from 'react';
import { Database, Inbox, Layers, Mail, RefreshCw, UserPlus, Users } from 'lucide-react';
import { useDeveloper, useModules, usePlanning } from '@/modules/planejamento/planning-provider';
import { Callout, Empty, LoadState } from '@/modules/planejamento/ui';
import { useToast } from '@/modules/layout/toast';
import { formatTimestamp } from '@/shared/format';
import { ACCESS_DOMAINS_LABEL, isExternalEmail } from '@/application/access-request';
import { hasSectionAccess } from '@/application/module-access';
import { classStatus } from '@/application/user-classes';
import type { User } from '@/domain/entities';
import { StandardActivitySettings } from './standard-activities';
import { SupplySettings } from './supply-settings';
import { UsersTable } from './users-table';
import { UserClassesPanel } from './user-classes';
import { useUserClasses, type UserClassesState } from './use-user-classes';
import { VersionHistory } from './version-history';
import { USER_TYPE_LABELS, USER_TYPE_ORDER, typeToProfile, type UserType } from './user-list';

/** Quem entrou pelo Portal Inteligência e ainda não tem obra (caminho B, 01/12/2026): o primeiro acesso
 * cria um perfil de consulta sem obra e sem módulo, e a pessoa não vê nada até o admin liberar na grade
 * abaixo. Substitui os "Pedidos de acesso" da antiga tela de login. Some quando não há ninguém esperando.
 * Desde as classes de usuário (20/12/2026, regra 11) quem chega pelo Portal entra também sem classe e fica aqui
 * até ter obra e classe. Sem as classes no ar (`classesReady` falso), vale só a obra, como antes. */
function AwaitingAccess({ users, emails, classesReady }: { users: User[]; emails: Record<string, string>; classesReady: boolean }) {
  const missing = (user: User) => {
    const noWork = user.workIds.length === 0;
    const noClass = classesReady && classStatus(user) === 'none';
    return noWork && noClass ? 'sem obra e sem classe' : noWork ? 'sem obra' : noClass ? 'sem classe' : '';
  };
  const waiting = users.filter(u => u.role !== 'admin' && missing(u));
  if (!waiting.length) return null;
  return (
    <section data-tour="config-requests" aria-labelledby="awaiting-title" className="panel mb-4 border-primary-ring p-5">
      <h3 id="awaiting-title" className="flex items-center gap-2 text-sm font-bold text-slate-800">
        <Inbox size={16} className="text-primary" aria-hidden />
        Aguardando liberação
        <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-white">{waiting.length}</span>
      </h3>
      <p className="mt-1 text-sm text-slate-500">
        {classesReady
          ? 'Pessoas sem obra liberada ou sem classe: entraram pelo Portal Inteligência (ou foram cadastradas) e ainda não veem nada. Libere as obras (visão Obras) e dê ao menos uma classe (visão Classes) na grade abaixo; os filtros "Sem obra liberada" e "Sem classe" mostram só elas. Quem não deve usar o Obra 360 se revoga no Portal.'
          : 'Pessoas sem obra liberada: entraram pelo Portal Inteligência (ou foram cadastradas) e ainda não veem nada. Libere as obras na grade abaixo (o filtro "Sem obra liberada" mostra só elas). Quem não deve usar o Obra 360 se revoga no Portal.'}
      </p>
      <ul className="mt-3 flex flex-wrap gap-2">
        {waiting.map(user => (
          <li key={user.id} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs">
            <span className="font-semibold text-slate-800">{user.name}</span>
            {emails[user.id] && <span className="text-slate-500"> · {emails[user.id]}</span>}
            <span className="font-semibold text-warning"> · {missing(user)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const CHIP_CHECK = 'size-3.5 shrink-0 cursor-pointer accent-primary disabled:cursor-default';

function InviteForm({ classes, onDone }: { classes: UserClassesState; onDone: () => void }) {
  const { toast } = useToast();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<UserType>('viewer');
  // Classes de usuário (20/12/2026, regra 11): o cadastro pede papel e classe juntos. Admin vê tudo e não precisa de
  // classe; sem a 0083 ou sem classe cadastrada, o campo some e o cadastro segue como antes.
  const [classIds, setClassIds] = useState<string[]>([]);
  const askClasses = !classes.unavailable && classes.classes.length > 0;
  const needsClass = askClasses && role !== 'admin';
  const chosenClasses = classes.classes.filter(k => classIds.includes(k.id)).map(k => k.id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Conta de fora da ATR e da Takt (13/11/2026): o cadastro pede uma confirmação a mais.
  const external = isExternalEmail(email);
  const [confirmedExternal, setConfirmedExternal] = useState(false);
  return (
    <form
      data-tour="config-invite"
      className="panel p-5"
      onSubmit={async e => {
        e.preventDefault();
        if (busy) return;
        if (needsClass && !chosenClasses.length) {
          setError('Escolha ao menos uma classe para a pessoa: é dela que vêm os módulos que ela abre.');
          return;
        }
        setBusy(true);
        setError('');
        try {
          const res = await fetch('/api/admin/invite', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            // TST vai como papel consulta com a marca de técnico de segurança (`typeToProfile`).
            body: JSON.stringify({
              email,
              name,
              ...typeToProfile(role),
              ...(needsClass ? { classIds: chosenClasses } : {}),
              ...(external ? { external: confirmedExternal } : {}),
            }),
          });
          const body = await res.json();
          if (!res.ok) throw new Error(body.error ?? 'Não foi possível cadastrar.');
          // Sucesso vai para o toast: o formulário limpa e o aviso não fica preso embaixo dele. Conta que já
          // existia e que o Portal vai recusar (`aviso`): toast que fica até o admin fechar.
          toast(
            body.aviso
              ? { title: `${body.email} cadastrado, mas ainda não entra.`, description: body.aviso, tone: 'danger' }
              : {
                  title: `${body.email} cadastrado.`,
                  description:
                    'Avise a pessoa para entrar pelo Portal Inteligência; nenhum e-mail é enviado. O Obra 360 precisa estar liberado para ela no Portal.',
                  tone: 'success',
                },
          );
          setEmail('');
          setName('');
          setClassIds([]);
          setConfirmedExternal(false);
          onDone();
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : 'Não foi possível cadastrar.');
        } finally {
          setBusy(false);
        }
      }}
    >
      <h3 className="flex items-center gap-2 text-sm font-bold text-slate-800">
        <UserPlus size={16} className="text-primary" aria-hidden />
        Cadastrar usuário
      </h3>
      <p className="mt-1 text-sm text-slate-500">
        A entrada é pelo Portal Inteligência: quem o Portal libera entra sozinho, sem obra{askClasses ? ' e sem classe' : ''}, e aparece em
        &quot;Aguardando liberação&quot;. Cadastre aqui para a pessoa já chegar com o papel
        {askClasses ? ' e ao menos uma classe (as classes dizem quais módulos ela abre; o Admin vê tudo e não precisa de classe)' : ''}; as
        obras se liberam na grade abaixo. Nenhum e-mail é enviado, e o Obra 360 precisa estar liberado para ela no Portal. Conta de fora da
        ATR e da Takt (um Gmail, por exemplo) pede uma confirmação a mais.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="block text-xs font-semibold text-slate-600">
          <span className="mb-1.5 block">E-mail</span>
          <input
            className="field w-72"
            type="email"
            required
            placeholder="nome@atrincorporadora.com.br"
            value={email}
            onChange={e => setEmail(e.target.value)}
          />
        </label>
        <label className="block text-xs font-semibold text-slate-600">
          <span className="mb-1.5 block">Nome (opcional)</span>
          <input className="field w-56" value={name} onChange={e => setName(e.target.value)} />
        </label>
        <label data-tour="config-invite-role" className="block text-xs font-semibold text-slate-600">
          <span className="mb-1.5 block">Papel</span>
          <select className="field w-40" value={role} onChange={e => setRole(e.target.value as UserType)}>
            {USER_TYPE_ORDER.map(type => (
              <option key={type} value={type}>
                {USER_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </label>
        <button className="button" type="submit" disabled={busy || (external && !confirmedExternal)}>
          <Mail size={15} aria-hidden />
          {busy ? 'Cadastrando…' : 'Cadastrar'}
        </button>
      </div>
      {needsClass && (
        <fieldset data-tour="config-invite-classes" className="mt-3">
          <legend className="mb-1.5 text-xs font-semibold text-slate-600">Classes (ao menos uma)</legend>
          <div className="flex flex-wrap gap-1.5">
            {classes.classes.map(k => {
              const on = chosenClasses.includes(k.id);
              return (
                <label
                  key={k.id}
                  title={k.description || undefined}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${
                    on ? 'border-primary bg-primary-soft text-primary-ink' : 'border-slate-200 bg-white text-slate-600 hover:border-primary'
                  }`}
                >
                  <input
                    type="checkbox"
                    className={CHIP_CHECK}
                    checked={on}
                    disabled={busy}
                    onChange={e => setClassIds(current => (e.target.checked ? [...current, k.id] : current.filter(id => id !== k.id)))}
                  />
                  {k.name}
                </label>
              );
            })}
          </div>
        </fieldset>
      )}
      {external && (
        <label className="mt-3 flex max-w-2xl items-start gap-2 text-sm text-slate-700">
          <input
            id="invite-external"
            type="checkbox"
            className="mt-0.5"
            checked={confirmedExternal}
            onChange={e => setConfirmedExternal(e.target.checked)}
          />
          <span>
            Este e-mail não é {ACCESS_DOMAINS_LABEL}. Confirmo o cadastro de uma <strong>conta externa</strong>: a pessoa entra pelo Portal
            Inteligência com esse e-mail e vê só as obras e os módulos que eu liberar (pelas classes).
          </span>
        </label>
      )}
      {error && (
        <div className="mt-3">
          <Callout tone="danger" role="alert">
            {error}
          </Callout>
        </div>
      )}
    </form>
  );
}

/** O que `GET /api/health` devolve: cada migração conhecida e se o banco já a tem. */
type Health = {
  checkedAt: string;
  summary: { total: number; applied: number; missing: string[]; criticalMissing: string[] };
  migrations: { migration: string; label: string; effect: string; critical: boolean; applied: boolean; detail?: string }[];
};

/** Estado do banco para o administrador. As migrações são aplicadas à mão no painel do Supabase e
 * não deixam registro, então a tela pergunta ao banco o que existe e lista o que falta — com o
 * efeito de cada ausência, para o admin saber se é "nada carrega" ou "só o 3D". */
function DatabaseHealth() {
  const [health, setHealth] = useState<Health>();
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(true);
  const check = useCallback(async (signal?: AbortSignal) => {
    setChecking(true);
    setError('');
    try {
      const res = await fetch('/api/health', { cache: 'no-store', signal });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? 'Não foi possível consultar o banco.');
      setHealth(body as Health);
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') return;
      setError(cause instanceof Error ? cause.message : 'Não foi possível consultar o banco.');
    } finally {
      if (!signal?.aborted) setChecking(false);
    }
  }, []);
  // Consulta ao montar; a verificação é abortada se o admin sair da tela antes da resposta.
  useEffect(() => {
    const controller = new AbortController();
    check(controller.signal);
    return () => controller.abort();
  }, [check]);

  const missing = health?.migrations.filter(m => !m.applied) ?? [];
  const critical = missing.filter(m => m.critical);
  const optional = missing.filter(m => !m.critical);

  return (
    <section data-tour="config-db" aria-labelledby="db-title">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id="db-title" className="flex items-center gap-2 text-sm font-bold text-slate-800">
          <Database size={16} className="text-primary" aria-hidden />
          Banco de dados
        </h2>
        <button data-tour="config-db-refresh" type="button" className="button-ghost" disabled={checking} onClick={() => check()}>
          <RefreshCw size={15} aria-hidden className={checking ? 'animate-spin' : ''} />
          {checking ? 'Verificando…' : 'Verificar de novo'}
        </button>
      </div>
      <div className="panel p-5">
        {error && (
          <Callout tone="danger" role="alert">
            {error}
          </Callout>
        )}
        {!health && !error && (
          <div role="status" aria-label="Consultando o banco" className="space-y-3">
            {[0, 1, 2, 3].map(i => (
              <div key={i} className="skeleton h-4" style={{ width: `${55 + i * 10}%` }} />
            ))}
          </div>
        )}
        {health && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              <strong className="font-semibold text-slate-800">
                {health.summary.applied} de {health.summary.total}
              </strong>{' '}
              migrações aplicadas · verificado em {formatTimestamp(health.checkedAt)}.
            </p>
            {critical.length > 0 && (
              <Callout tone="danger" role="alert">
                <strong className="font-semibold">
                  {critical.length === 1 ? 'Migração crítica faltando.' : `${critical.length} migrações críticas faltando.`}
                </strong>{' '}
                Sem elas as telas não carregam — aplique no painel do Supabase antes de qualquer outra coisa.
                {critical.map(m => (
                  <span key={m.migration} className="mt-1 block">
                    <code className="text-xs">{m.migration}</code> · {m.label} — {m.effect}
                  </span>
                ))}
              </Callout>
            )}
            {optional.length > 0 && (
              <Callout tone="warning" role="status">
                <strong className="font-semibold">
                  {optional.length === 1 ? 'Migração opcional faltando.' : `${optional.length} migrações opcionais faltando.`}
                </strong>{' '}
                O sistema funciona, mas a funcionalidade correspondente fica indisponível.
                {optional.map(m => (
                  <span key={m.migration} className="mt-1 block">
                    <code className="text-xs">{m.migration}</code> · {m.label} — {m.effect}
                  </span>
                ))}
              </Callout>
            )}
            {missing.length === 0 && (
              <Callout tone="success" role="status">
                Todas as migrações conhecidas estão aplicadas.
              </Callout>
            )}
            <div className="overflow-x-auto custom-scrollbar" role="region" aria-label="Migrações do banco" tabIndex={0}>
              <table className="data-table min-w-[640px]">
                <thead>
                  <tr>
                    <th scope="col">Situação</th>
                    <th scope="col">Migração</th>
                    <th scope="col">O que faz</th>
                    <th scope="col">Sem ela</th>
                  </tr>
                </thead>
                <tbody>
                  {health.migrations.map(m => {
                    // Faltando crítica é perigo; faltando opcional é aviso; aplicada é sucesso. Sempre com o texto.
                    const pill = m.applied
                      ? 'border-success-ring bg-success-soft text-success'
                      : m.critical
                        ? 'border-danger-ring bg-danger-soft text-danger'
                        : 'border-warning-ring bg-warning-soft text-warning';
                    return (
                      <tr key={m.migration}>
                        <td>
                          <span
                            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold ${pill}`}
                          >
                            {m.applied ? 'Aplicada' : m.critical ? 'Faltando · crítica' : 'Faltando'}
                          </span>
                          {m.detail && <span className="mt-1 block text-xs text-warning">{m.detail}</span>}
                        </td>
                        <th scope="row">
                          <code className="text-xs font-semibold">{m.migration}</code>
                        </th>
                        <td>{m.label}</td>
                        <td className="text-xs">{m.effect}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

export function SettingsManager() {
  const [emails, setEmails] = useState<Record<string, string>>({});
  const loadEmails = () =>
    fetch('/api/admin/users', { cache: 'no-store' })
      .then(r => r.json())
      .then(b => setEmails(b.emails ?? {}))
      .catch(() => {});
  useEffect(() => {
    loadEmails();
  }, []);

  const c = usePlanning();
  // 20/12/2026: o bloco "Takt por obra" (takt padrão e início do 1º vagão de cada sequência, só de quem desenvolve) saiu
  // a pedido do usuário; os comandos `set_takt` e `set_sequence_start` continuam no servidor, sem tela que os chame.
  const developer = useDeveloper();
  const modules = useModules();
  // Classes de usuário (20/12/2026): só o admin lê; a rota recusa os demais.
  const admin = c.state === 'ready' && c.planning.data.users.some(u => u.id === c.actorId && u.role === 'admin');
  const classes = useUserClasses(admin);
  if (c.state !== 'ready') return <LoadState error={c.state === 'error'} />;
  const { data } = c.planning;
  const actor = data.users.find(u => u.id === c.actorId);
  // 15/12/2026 (cronograma de suprimentos, regras 2 e 5 do modelo; antes, 09/12, os pacotes de compra): quem tem o
  // módulo Suprimentos (chave `compras`) sem ser admin cuida aqui dos insumos, lead times, insumos por atividade e do
  // macrofluxo padrão. As seções decidem também pela rota (`/api/suprimentos/catalogo`): se ela nega, fica o aviso.
  if (actor?.role !== 'admin') {
    const restricted = (
      <div data-tour="config-restrito" className="panel p-6">
        <Empty>Acesso restrito a administradores.</Empty>
      </div>
    );
    if (!hasSectionAccess('compras', { developer, modules })) return restricted;
    return (
      <div className="space-y-8">
        <SupplySettings quiet fallback={restricted} />
        <StandardActivitySettings quiet />
      </div>
    );
  }

  // As pessoas com as classes e os módulos gravados pela rota das classes por cima do planejamento carregado: o do
  // admin passa de 15 MB e não recarrega a cada clique.
  const users = classes.mergeUsers(data.users);
  const classesReady = !classes.loading && !classes.unavailable && classes.classes.length > 0;

  return (
    <div className="space-y-8">
      {/* Classes de usuário (20/12/2026, regras 1, 8 e 9): o que cada classe abre, antes da grade que dá a classe a cada
          pessoa. As pessoas vêm com as classes recém-gravadas por cima do planejamento (`mergeUsers`). */}
      <section aria-labelledby="classes-title">
        <h2 id="classes-title" className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-800">
          <Layers size={16} className="text-primary" aria-hidden />
          Classes de usuário
        </h2>
        <UserClassesPanel state={classes} users={users} />
      </section>

      <section aria-labelledby="users-title">
        <h2 id="users-title" className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-800">
          <Users size={16} className="text-primary" aria-hidden />
          Usuários e acessos
        </h2>
        <AwaitingAccess users={users} emails={emails} classesReady={classesReady} />
        <div className="mb-4">
          <InviteForm
            classes={classes}
            onDone={() => {
              c.refresh();
              loadEmails();
            }}
          />
        </div>
        {/* As marcas do tour de cada linha (papel, excluir, células) se repetem em todas; o tour destaca a
            primeira que aparece — a de excluir, portanto, nunca na sua própria linha. */}
        <UsersTable
          users={users}
          works={data.works}
          emails={emails}
          actorId={c.actorId}
          classes={classes}
          onDeleted={() => {
            c.refresh();
            loadEmails();
          }}
        />
      </section>

      {/* Cronograma de suprimentos (15/12/2026): insumos e lead times, insumos por atividade e macrofluxo padrão com o
          de-para de cada obra. As seções só aparecem para quem a rota aceita. */}
      <SupplySettings />

      <StandardActivitySettings />

      <DatabaseHealth />

      <VersionHistory />
    </div>
  );
}
