'use client';
import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import { ScheduleSheet } from '@/modules/medio-prazo/schedule-sheet';
import type { LookAheadSection } from '@/modules/medio-prazo/look-ahead-overview';
import { LoadState } from '@/modules/planejamento/ui';

/**
 * As seções da aba 1.2, uma de cada vez. A página (Server Component) importava todas e o navegador baixava o
 * JavaScript das seções de apoio mesmo para quem só abre o cronograma. A divisão do pacote só acontece quando quem
 * pede o `import()` é um componente cliente, por isso a troca mora aqui e não na página.
 *
 * O Cronograma, que abre por padrão, continua no pacote de entrada (é a maior parte dele). As seções de apoio baixam
 * quando são abertas: na primeira vez aparece o esqueleto de carga por um instante. Quem abre o endereço já com
 * `?secao=` recebe a seção no HTML do servidor, como antes.
 *
 * Os identificadores são os de `SECTIONS` em `app/(app)/obras/[obraId]/medio-prazo/page.tsx`. Seção nova: acrescente
 * aqui e lá (o TypeScript reclama se faltar aqui).
 */
export type MidTermSectionId = 'cronograma' | LookAheadSection | 'recursos' | 'linha-de-base';

// As quatro seções que leem a janela de 90 dias são desenhadas pelo mesmo componente, que recebe qual delas mostrar.
const LOOK_AHEAD: readonly string[] = ['janela', 'equipes', 'cobertura', 'historico'] satisfies LookAheadSection[];
const isLookAhead = (value: MidTermSectionId): value is LookAheadSection => LOOK_AHEAD.includes(value);

// Sem `loading` em cada uma: todas suspendem no mesmo limite abaixo.
const LookAheadOverview = dynamic(() => import('@/modules/medio-prazo/look-ahead-overview').then(m => m.LookAheadOverview));
const ResourceAnalysis = dynamic(() => import('@/modules/medio-prazo/resource-analysis').then(m => m.ResourceAnalysis));
const BaselineDelays = dynamic(() => import('@/modules/medio-prazo/baseline-delays').then(m => m.BaselineDelays));

export function MidTermSections({ workId, section }: { workId: string; section: MidTermSectionId }) {
  const lookAhead = isLookAhead(section);
  return (
    // `key`: cada seção ganha um limite novo, então o esqueleto aparece assim que a aba troca, em vez de a seção
    // antiga ficar na tela sem aviso até o arquivo da nova chegar. As quatro seções da janela dividem a mesma chave:
    // são o mesmo componente e trocar entre elas não o desmonta, como já era.
    <Suspense key={lookAhead ? 'janela-de-90-dias' : section} fallback={<LoadState />}>
      {section === 'cronograma' && <ScheduleSheet workId={workId} />}
      {lookAhead && <LookAheadOverview workId={workId} section={section} />}
      {section === 'recursos' && <ResourceAnalysis workId={workId} />}
      {section === 'linha-de-base' && <BaselineDelays workId={workId} />}
    </Suspense>
  );
}
