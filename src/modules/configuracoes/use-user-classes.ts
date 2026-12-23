'use client';
import { useCallback, useEffect, useState } from 'react';
import { usePlanning } from '@/modules/planejamento/planning-provider';
import { normalizeModules } from '@/application/module-access';
import { isNoticeSection, type UserClass } from '@/application/user-classes';
import type { User } from '@/domain/entities';

/** Classes de usuário na tela de Configurações (20/12/2026): a lista vem de `GET /api/admin/classes` (só admin) e
 * cada gravação vai por `POST` na mesma rota, que devolve a lista nova e as pessoas regravadas (classes e módulos
 * recalculados). Essas pessoas ficam por cima do planejamento carregado (`mergeUsers`) até a próxima recarga dele do
 * banco (`updatedAt` do provedor), que já as traz: o planejamento do admin passa de 15 MB e não desce a cada clique. A
 * projeção local de um comando não conta como recarga, então a sobreposição sobrevive a ela. */
export type ClassAction =
  | { action: 'create'; name: string; description?: string; modules?: string[]; copyFrom?: string }
  | { action: 'update'; classId: string; name?: string; description?: string; modules?: string[] }
  | { action: 'delete'; classId: string }
  | { action: 'assign'; userId: string; classId: string; enabled: boolean }
  | { action: 'replace'; userId: string; classIds: string[] }
  | { action: 'batch'; userIds: string[]; classIds: string[]; enabled: boolean };

type ChangedUser = { id: string; classIds: string[]; modules: string[] };
export type ClassActionResult = { classes: UserClass[]; classId?: string; affected?: number; changed?: number; users?: ChangedUser[] };

export interface UserClassesState {
  classes: UserClass[];
  /** Primeira leitura ainda não voltou. */
  loading: boolean;
  /** A migração 0083 não está aplicada: a tela mostra o aviso e esconde o que depende das classes. */
  unavailable: boolean;
  error: string;
  /** Grava e devolve a resposta; recusa vira `Error` com a mensagem do servidor. */
  run: (action: ClassAction) => Promise<ClassActionResult>;
  reload: () => Promise<void>;
  /** As pessoas do planejamento com as classes e os módulos gravados depois da última carga dele. */
  mergeUsers: (users: User[]) => User[];
}

const OVERRIDE_GRACE_MS = 60_000;

export function useUserClasses(enabled = true): UserClassesState {
  const planning = usePlanning();
  const reloadedAt = planning.state === 'ready' ? planning.updatedAt : 0;
  const [classes, setClasses] = useState<UserClass[]>([]);
  // Pessoas regravadas pela rota, por id, com a hora da gravação. Recarga do planejamento depois dela já traz o banco
  // com a mudança: a sobreposição daquela pessoa cai sozinha.
  const [overrides, setOverrides] = useState<ReadonlyMap<string, ChangedUser & { at: number }>>(() => new Map());
  const [loading, setLoading] = useState(enabled);
  const [unavailable, setUnavailable] = useState(false);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/classes', { cache: 'no-store' });
      const body = (await res.json().catch(() => ({}))) as { classes?: UserClass[]; unavailable?: boolean; error?: string };
      if (!res.ok) throw new Error(body.error ?? 'Não foi possível ler as classes de usuário.');
      setClasses(body.classes ?? []);
      setUnavailable(body.unavailable === true);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível ler as classes de usuário.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (enabled) void reload();
  }, [enabled, reload]);

  const run = useCallback(async (action: ClassAction): Promise<ClassActionResult> => {
    const res = await fetch('/api/admin/classes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(action),
    });
    const body = (await res.json().catch(() => ({}))) as Partial<ClassActionResult> & { error?: string };
    if (!res.ok) throw new Error(body.error ?? 'Não foi possível salvar.');
    if (body.classes) setClasses(body.classes);
    const changed = body.users ?? [];
    if (changed.length)
      setOverrides(current => {
        const next = new Map(current);
        const at = Date.now();
        for (const user of changed) next.set(user.id, { ...user, at });
        return next;
      });
    return { classes: body.classes ?? [], classId: body.classId, affected: body.affected, changed: body.changed, users: changed };
  }, []);

  const mergeUsers = useCallback(
    (users: User[]) => {
      if (!overrides.size) return users;
      return users.map(user => {
        const change = overrides.get(user.id);
        // Uma recarga que chega até 1 min depois da gravação pode ter saído antes dela (o planejamento do admin é
        // grande): só uma recarga mais tardia desfaz a sobreposição.
        if (!change || reloadedAt > change.at + OVERRIDE_GRACE_MS) return user;
        const { classIds: _drop, ...rest } = user;
        void _drop;
        // Da gravação vêm só os módulos das classes; os avisos seguem os do planejamento, que o comando por pessoa
        // atualiza na hora (marcar um aviso logo depois de dar a classe não fica preso na sobreposição).
        const modules = normalizeModules([
          ...change.modules.filter(m => !isNoticeSection(m)),
          ...(user.modules ?? []).filter(isNoticeSection),
        ]);
        return { ...rest, modules, ...(change.classIds.length ? { classIds: change.classIds } : {}) };
      });
    },
    [overrides, reloadedAt],
  );

  return { classes, loading, unavailable, error, run, reload, mergeUsers };
}
