'use client';
import type { ReactNode } from 'react';
import { usePlanningBase } from '@/modules/planejamento/planning-provider';
import { WORK_TABS } from '@/modules/layout/work-nav';
import { HelpNote } from '@/modules/layout/help-note';

type Section = (typeof WORK_TABS)[number]['section'];

/** Cabeçalho comum às quatro abas: número, código da obra, título, uma linha do que a aba responde e,
 * quando houver, a ajuda "Como funciona" com a explicação longa. `children` são as ações e os
 * alternadores da aba, à direita. */
export function TabHeader({
  workId,
  section,
  description,
  help,
  helpTitle,
  children,
}: {
  workId: string;
  section: Section;
  description?: ReactNode;
  help?: ReactNode;
  helpTitle?: string;
  children?: ReactNode;
}) {
  // Só o código e o nome da obra: a base basta, e o cabeçalho não espera a carga completa (22/12/2026).
  const context = usePlanningBase();
  const tab = WORK_TABS.find(t => t.section === section)!;
  // O código da tela no menu ("1.3"; o dashboard é o zero). O planejamento de vagão leva o do longo prazo.
  const number = tab.number;
  const work = context.state === 'ready' ? context.planning.data.works.find(w => w.id === workId) : undefined;
  return (
    <header data-tour="tab-header" className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="flex min-w-0 items-start gap-4">
        {/* O número da aba, no mesmo chip da lateral: liga o título ao item aceso do menu. */}
        <span
          aria-hidden
          className="mt-1 hidden h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-800 text-lg font-bold tabular-nums text-white shadow-md shadow-brand-900/20 ring-1 ring-brand-900/10 sm:grid"
        >
          {number}
        </span>
        <div className="min-w-0">
          <p className="eyebrow">
            Aba {number}
            {work ? ` · ${work.code} · ${work.name}` : ''}
          </p>
          <h1 className="page-title">{tab.label}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="text-sm text-slate-500">{description ?? tab.hint}</p>
            {help && (
              <span data-tour="tab-ajuda" className="inline-flex">
                <HelpNote title={helpTitle ?? `Como funciona: ${tab.label.toLowerCase()}`} compact>
                  {help}
                </HelpNote>
              </span>
            )}
          </div>
        </div>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}
