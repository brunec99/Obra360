'use client';
import { useEffect, useRef } from 'react';
import { History } from 'lucide-react';
import {
  APP_VERSIONS,
  CURRENT_VERSION,
  VERSION_LEVEL_LABEL,
  formatVersion,
  formatVersionDate,
  type VersionLevel,
} from '@/domain/app-version';

/** Cor da etiqueta do nível: evolução (A) em destaque, funcionalidade (B) na cor da marca, correção (C) neutra.
 * O texto vai sempre junto, a cor só reforça. */
const LEVEL_PILL: Record<VersionLevel, string> = {
  major: 'border-warning-ring bg-warning-soft text-warning',
  feature: 'border-primary-ring bg-primary-soft text-primary',
  fix: 'border-slate-200 bg-slate-50 text-slate-600',
};

function LevelPill({ level }: { level: VersionLevel }) {
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold ${LEVEL_PILL[level]}`}>
      {VERSION_LEVEL_LABEL[level]}
    </span>
  );
}

function CurrentPill() {
  return (
    <span className="inline-flex rounded-full border border-success-ring bg-success-soft px-2 py-0.5 text-[11px] font-semibold text-success">
      Em uso
    </span>
  );
}

/** "Versões do sistema" em Configurações (01/12/2026): o histórico de publicações, do código que está
 * rodando. A primeira linha é a versão em uso, a mesma que a lateral mostra. A lateral do admin chega aqui
 * por `/configuracoes#versoes`; como a seção só aparece depois que a tela carrega, a rolagem até ela é feita
 * aqui, ao montar. */
export function VersionHistory() {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (window.location.hash === '#versoes') ref.current?.scrollIntoView({ block: 'start' });
  }, []);

  return (
    <section ref={ref} id="versoes" data-tour="config-versoes" aria-labelledby="versoes-title" className="scroll-mt-20">
      <h2 id="versoes-title" className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-800">
        <History size={16} className="text-primary" aria-hidden />
        Versões do sistema
      </h2>
      <div className="panel space-y-4 p-5">
        <p className="text-sm text-slate-600">
          Em uso: <strong className="font-semibold text-slate-800">{formatVersion(CURRENT_VERSION.version)}</strong>, publicada em{' '}
          {formatVersionDate(CURRENT_VERSION.date)}. O número é <strong className="font-semibold text-slate-800">V A.B.C</strong>: A muda em
          evoluções grandes (como troca de domínio ou de servidor), B em funcionalidade nova e C em correções e pequenas melhorias. Ao subir
          um número, os da direita voltam a 1.
        </p>
        {/* No celular, um cartão por versão: na tabela, "O que mudou" ficava escondido à direita. */}
        <ol className="space-y-3 md:hidden" aria-label="Histórico de versões">
          {APP_VERSIONS.map(entry => (
            <li
              key={entry.version}
              className="rounded-xl border border-slate-200 p-4"
              aria-current={entry === CURRENT_VERSION ? 'true' : undefined}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-800">{formatVersion(entry.version)}</span>
                {entry === CURRENT_VERSION && <CurrentPill />}
                <span className="text-xs text-slate-500">{formatVersionDate(entry.date)}</span>
                <LevelPill level={entry.level} />
              </div>
              <p className="mt-2 text-sm font-medium text-slate-800">{entry.title}</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-slate-600">
                {entry.changes.map(change => (
                  <li key={change}>{change}</li>
                ))}
              </ul>
              {entry.commit && <code className="mt-2 block text-xs text-slate-500">{entry.commit}</code>}
            </li>
          ))}
        </ol>
        <div className="hidden overflow-x-auto custom-scrollbar md:block" role="region" aria-label="Histórico de versões" tabIndex={0}>
          <table className="data-table min-w-[720px]">
            <thead>
              <tr>
                <th scope="col">Versão</th>
                <th scope="col">Data</th>
                <th scope="col">Tipo</th>
                <th scope="col">O que mudou</th>
                <th scope="col">Commit</th>
              </tr>
            </thead>
            <tbody>
              {APP_VERSIONS.map(entry => {
                const current = entry === CURRENT_VERSION;
                return (
                  <tr key={entry.version} aria-current={current ? 'true' : undefined}>
                    <th scope="row" className="whitespace-nowrap align-top">
                      <span className="font-semibold text-slate-800">{formatVersion(entry.version)}</span>
                      {current && (
                        <span className="ml-2">
                          <CurrentPill />
                        </span>
                      )}
                    </th>
                    <td className="whitespace-nowrap align-top">{formatVersionDate(entry.date)}</td>
                    <td className="align-top">
                      <LevelPill level={entry.level} />
                    </td>
                    <td className="align-top">
                      <p className="font-medium text-slate-800">{entry.title}</p>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-slate-600">
                        {entry.changes.map(change => (
                          <li key={change}>{change}</li>
                        ))}
                      </ul>
                    </td>
                    <td className="align-top">
                      {entry.commit ? (
                        <code className="text-xs">{entry.commit}</code>
                      ) : (
                        <span className="text-xs text-slate-400" title="O commit é anotado na publicação seguinte">
                          —
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
