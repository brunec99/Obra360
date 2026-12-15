'use client';
import { useCallback, useEffect, useState } from 'react';
import { Database, Inbox, Mail, RefreshCw, Timer, UserPlus, Users } from 'lucide-react';
import { useDeveloper, useModules, usePlanning } from '@/modules/planejamento/planning-provider';
import { Callout, Empty, LoadState } from '@/modules/planejamento/ui';
import { useToast } from '@/modules/layout/toast';
import { formatTimestamp } from '@/shared/format';
import type { Command } from '@/application/use-cases/commands';
import { ACCESS_DOMAINS_LABEL, isExternalEmail } from '@/application/access-request';
import { hasSectionAccess } from '@/application/module-access';
import type { User } from '@/domain/entities';
import { StandardActivitySettings } from './standard-activities';
import { SupplySettings } from './supply-settings';
import { UsersTable } from './users-table';
import { VersionHistory } from './version-history';
import { USER_TYPE_LABELS, USER_TYPE_ORDER, typeToProfile, type UserType } from './user-list';

function useCommand() {
  const c = usePlanning();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (command: Command) => {
    if (c.state !== 'ready' || busy) return;
    setBusy(true);
    setError('');
    try {
      await c.execute(command);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Falha ao salvar.');
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

function TaktField({ sequenceId, taktDays }: { sequenceId: string; taktDays: number }) {
  const { busy, error, run } = useCommand();
  const [value, setValue] = useState(String(taktDays));
  const dirty = value !== String(taktDays);
  return (
    <div data-tour="config-takt-field" className="flex items-center gap-2">
      <input
        className="field w-20 py-1.5 text-sm"
        type="number"
        min={1}
        max={365}
        value={value}
        aria-label="Takt em dias"
        onChange={e => setValue(e.target.value)}
      />
      <span className="text-xs text-slate-400">dias</span>
      {dirty && (
        <button
          className="button px-3 py-1.5 text-xs"
          disabled={busy}
          onClick={() => run({ type: 'set_takt', sequenceId, taktDays: Number(value) })}
        >
          Salvar
        </button>
      )}
      {error && (
        <span className="text-xs text-danger" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

function StartDateField({ sequenceId, startDate }: { sequenceId: string; startDate?: string }) {
  const { busy, error, run } = useCommand();
  const [value, setValue] = useState(startDate ?? '');
  const dirty = value !== (startDate ?? '');
  return (
    <div data-tour="config-start-date" className="flex items-center gap-2">
      <input
        className="field w-36 py-1.5 text-sm"
        type="date"
        value={value}
        aria-label="Início do primeiro vagão"
        onChange={e => setValue(e.target.value)}
      />
      {dirty && (
        <button
          className="button px-3 py-1.5 text-xs"
          disabled={busy}
          onClick={() => run({ type: 'set_sequence_start', sequenceId, startDate: value || null })}
        >
          Salvar
        </button>
      )}
      {error && (
        <span className="text-xs text-danger" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

/** Quem entrou pelo Portal Inteligência e ainda não tem obra (caminho B, 01/12/2026): o primeiro acesso
 * cria um perfil de consulta sem obra e sem módulo, e a pessoa não vê nada até o admin liberar na grade
 * abaixo. Substitui os "Pedidos de acesso" da antiga tela de login. Some quando não há ninguém esperando. */
function AwaitingAccess({ users, emails }: { users: User[]; emails: Record<string, string> }) {
  const waiting = users.filter(u => u.role !== 'admin' && u.workIds.length === 0);
  if (!waiting.length) return null;
  return (
    <section data-tour="config-requests" aria-labelledby="awaiting-title" className="panel mb-4 border-primary-ring p-5">
      <h3 id="awaiting-title" className="flex items-center gap-2 text-sm font-bold text-slate-800">
        <Inbox size={16} className="text-primary" aria-hidden />
        Aguardando liberação
        <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-white">{waiting.length}</span>
      </h3>
      <p className="mt-1 text-sm text-slate-500">
        Pessoas sem obra liberada: entraram pelo Portal Inteligência (ou foram cadastradas) e ainda não veem nada. Libere obras e módulos na
        grade abaixo (o filtro &quot;Sem obra liberada&quot; mostra só elas). Quem não deve usar o Obra 360 se revoga no Portal.
      </p>
      <ul className="mt-3 flex flex-wrap gap-2">
        {waiting.map(user => (
          <li key={user.id} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs">
            <span className="font-semibold text-slate-800">{user.name}</span>
            {emails[user.id] && <span className="text-slate-500"> · {emails[user.id]}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function InviteForm({ onDone }: { onDone: () => void }) {
  const { toast } = useToast();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<UserType>('viewer');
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
        setBusy(true);
        setError('');
        try {
          const res = await fetch('/api/admin/invite', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            // TST vai como papel consulta com a marca de técnico de segurança (`typeToProfile`).
            body: JSON.stringify({ email, name, ...typeToProfile(role), ...(external ? { external: confirmedExternal } : {}) }),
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
        A entrada é pelo Portal Inteligência: quem o Portal libera entra sozinho, sem obra, e aparece em &quot;Aguardando liberação&quot;.
        Cadastre aqui para a pessoa já chegar com papel e obras. Nenhum e-mail é enviado, e o Obra 360 precisa estar liberado para ela no
        Portal. Conta de fora da ATR e da Takt (um Gmail, por exemplo) pede uma confirmação a mais.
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
            Inteligência com esse e-mail e vê só as obras e os módulos que eu liberar.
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
  // Takt e início da sequência são dos vagões, ainda em desenvolvimento; usuários e acessos ficam abertos.
  const developer = useDeveloper();
  const modules = useModules();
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

  return (
    <div className="space-y-8">
      {developer && (
        <section aria-labelledby="takt-title">
          <h2 id="takt-title" className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-800">
            <Timer size={16} className="text-primary" aria-hidden />
            Takt por obra
          </h2>
          <div data-tour="config-takt" className="panel divide-y divide-slate-100">
            {data.works.length === 0 && (
              <div className="p-5">
                <Empty>Nenhuma obra cadastrada.</Empty>
              </div>
            )}
            {data.works.map(work => {
              const sequences = data.sequences.filter(s => s.workId === work.id);
              return (
                <div key={work.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
                  <div>
                    <p className="text-sm font-semibold text-slate-800">{work.name}</p>
                    <p className="text-xs text-slate-400">{work.code}</p>
                  </div>
                  <div className="space-y-2">
                    {sequences.length === 0 ? (
                      <p className="text-xs text-slate-400">Nenhuma sequência cadastrada</p>
                    ) : (
                      sequences.map(s => (
                        <div key={s.id} className="flex flex-wrap items-center gap-3">
                          <span className="text-xs text-slate-500">{s.name}</span>
                          <TaktField sequenceId={s.id} taktDays={s.defaultTaktDays} />
                          <span className="text-xs text-slate-400">início do 1º vagão (até liberar)</span>
                          <StartDateField sequenceId={s.id} startDate={s.startDate} />
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section aria-labelledby="users-title">
        <h2 id="users-title" className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-800">
          <Users size={16} className="text-primary" aria-hidden />
          Usuários e acessos
        </h2>
        <AwaitingAccess users={data.users} emails={emails} />
        <div className="mb-4">
          <InviteForm
            onDone={() => {
              c.refresh();
              loadEmails();
            }}
          />
        </div>
        {/* As marcas do tour de cada linha (papel, excluir, células) se repetem em todas; o tour destaca a
            primeira que aparece — a de excluir, portanto, nunca na sua própria linha. */}
        <UsersTable
          users={data.users}
          works={data.works}
          emails={emails}
          actorId={c.actorId}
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
