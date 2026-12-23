'use client';
import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { LobView } from '@/modules/longo-prazo/lob/lob-view';
import { Callout, LoadState } from '@/modules/planejamento/ui';

/**
 * As visões da aba 1.1, uma de cada vez. A página (Server Component) importava as oito de uma vez e o navegador
 * baixava o JavaScript de todas para mostrar uma só: o Gantt de legalização, sozinho, traz a grade inteira do médio
 * prazo. A divisão do pacote só acontece quando quem pede o `import()` é um componente cliente, por isso a troca mora
 * aqui e não na página.
 *
 * A Linha de Balanço, que abre por padrão, continua no pacote de entrada. As outras baixam quando são abertas: na
 * primeira vez aparece o esqueleto de carga por um instante; depois o navegador guarda o arquivo. Quem abre o
 * endereço já com `?visao=` recebe a visão no HTML do servidor, como antes.
 *
 * Os identificadores são os de `VIEWS` em `app/(app)/obras/[obraId]/longo-prazo/page.tsx`. Visão nova: acrescente
 * aqui e lá (o TypeScript reclama se faltar aqui).
 */
export type LongTermViewId = 'lob' | 'fluxos' | 'medicoes' | 'curva-s' | 'custos' | 'legalizacao' | 'prevision' | 'planejador';

// Sem `loading` em cada uma: todas suspendem no mesmo limite abaixo, e as três partes de "Vagões" dividem um só
// esqueleto em vez de três empilhados.
const FlowsView = dynamic(() => import('@/modules/longo-prazo/lob/flows-view').then(m => m.FlowsView));
const MeasurementsView = dynamic(() => import('@/modules/longo-prazo/lob/measurements-view').then(m => m.MeasurementsView));
const LobCurveView = dynamic(() => import('@/modules/longo-prazo/lob/lob-curve-view').then(m => m.LobCurveView));
const CostsView = dynamic(() => import('@/modules/longo-prazo/lob/costs-view').then(m => m.CostsView));
const LegalizationView = dynamic(() => import('@/modules/longo-prazo/legalizacao/legalization-view').then(m => m.LegalizationView));
const LongTermPlanner = dynamic(() => import('@/modules/longo-prazo/planner/long-term-planner').then(m => m.LongTermPlanner));
const LineOfBalance = dynamic(() => import('@/modules/longo-prazo/line-of-balance').then(m => m.LineOfBalance));
const SCurve = dynamic(() => import('@/modules/longo-prazo/s-curve').then(m => m.SCurve));
const BaselinesOverview = dynamic(() => import('@/modules/longo-prazo/baselines-overview').then(m => m.BaselinesOverview));

/** `plannerHref`: o endereço da visão Planejador, montado pela página (é ela que conhece a regra do `?visao=`). */
export function LongTermViews({ workId, view, plannerHref }: { workId: string; view: LongTermViewId; plannerHref: string }) {
  return (
    // `key`: cada visão ganha um limite novo, então o esqueleto aparece assim que a aba troca. Com o limite já
    // montado, o React seguraria a visão antiga na tela, sem aviso nenhum, até o arquivo da nova chegar.
    <Suspense key={view} fallback={<LoadState />}>
      {view === 'lob' && <LobView workId={workId} />}
      {view === 'fluxos' && <FlowsView workId={workId} />}
      {view === 'medicoes' && <MeasurementsView workId={workId} />}
      {view === 'curva-s' && <LobCurveView workId={workId} />}
      {view === 'custos' && <CostsView workId={workId} />}
      {view === 'legalizacao' && <LegalizationView workId={workId} />}
      {view === 'planejador' && <LongTermPlanner workId={workId} />}
      {view === 'prevision' && (
        <>
          <Callout tone="info">
            Atividades dos vagões, só leitura: para mudar datas, serviços ou pavimentos, edite o{' '}
            <Link className="text-link" href={plannerHref}>
              Planejador
            </Link>{' '}
            e use "Gerar vagões".
          </Callout>
          <LineOfBalance workId={workId} />
          <SCurve workId={workId} />
          <BaselinesOverview workId={workId} />
        </>
      )}
    </Suspense>
  );
}
