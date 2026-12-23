'use client';
import { Fragment } from 'react';
import Link from 'next/link';
import { Smartphone } from 'lucide-react';
import { TabHeader } from '@/modules/layout/tab-header';
import { usePlanningBase } from '@/modules/planejamento/planning-provider';
import { LoadState, Missing } from '@/modules/planejamento/ui';
import {
  DAILY_RESPONSIBLES_ANCHOR,
  DIARY_NOBODY_TEXT,
  diaryReminderPhrase,
  diaryResponsiblesNote,
  nameSeparator,
} from '@/modules/configuracoes/daily-responsibles-view';
import { workPath } from '@/shared/format';
import { useDiaryResponsibles } from './api';
import { DiaryEditor } from './diary-editor';

/** Aba 3.4, Diário de Obra (24/11/2026): o cabeçalho da aba e o editor, que é o mesmo do modo de campo
 * (`/campo/diario`). O planejamento só entra aqui para dizer o nome da obra e conferir o acesso; o diário tem
 * leitura e gravação próprias (`/api/diario/*`), fora do snapshot.
 *
 * Responsáveis pelo diário (20/12/2026, regra 10 do modelo): no alto, para todo mundo da obra ver, quem recebe o
 * lembrete das 10h e das 15h, com o caminho para mudar em Configurações da obra; sem ninguém, o aviso. Vem da mesma
 * leitura do dia que o editor faz (`responsibles` de `GET /api/diario`); o modo de campo não mostra. */
export function DiaryOverview({ workId, initialDate }: { workId: string; initialDate?: string }) {
  // Só obras e usuários: abre pela base, sem esperar a carga completa do planejamento (22/12/2026).
  const context = usePlanningBase();
  const note = diaryResponsiblesNote(useDiaryResponsibles(workId));
  if (context.state !== 'ready') return <LoadState error={context.state === 'error'} />;
  const { planning } = context;
  const work = planning.data.works.find(w => w.id === workId);
  const actor = planning.data.users.find(u => u.id === context.actorId);
  if (!work || !actor?.workIds.includes(workId)) return <Missing label="Obra não encontrada" />;
  const fieldHref = `/campo/diario?obra=${encodeURIComponent(work.id)}&nome=${encodeURIComponent(work.name)}&codigo=${encodeURIComponent(work.code)}`;
  const responsiblesHref = `${workPath(workId, 'configuracoes')}#${DAILY_RESPONSIBLES_ANCHOR}`;
  return (
    <>
      <TabHeader
        workId={workId}
        section="diario"
        description="O diário do dia, preenchido aqui e enviado ao Sienge pelo botão."
        help={
          <>
            <p>Um diário por obra e dia: clima e jornada, atividades, mão de obra, equipamentos, ocorrências, observações e fotos.</p>
            <p>
              O que você preenche fica guardado no aparelho a cada alteração e é salvo no servidor em seguida. Sem sinal, fica na fila e
              sobe sozinho quando o sinal volta.
            </p>
            <p>
              A mão de obra vem da lista de presença do Histograma (3.2): o almoxarife marca quem está na obra, copia a lista, e o efetivo
              do dia aparece aqui. O diário não edita a mão de obra; para mudar, corrija a lista do dia e copie de novo. Sem mão de obra no
              dia, o diário não vai ao Sienge.
            </p>
            <p>
              Nada vai ao Sienge sozinho. O botão “Enviar ao Sienge” mostra a conferência antes; depois de enviado, o diário fica travado.
            </p>
          </>
        }
      >
        {note?.kind === 'names' && (
          <p data-tour="diario-responsaveis" className="text-[13px] text-slate-600">
            Responsáveis:{' '}
            {note.names.map((name, index) => (
              <Fragment key={`${index}-${name}`}>
                {nameSeparator(index, note.names.length)}
                <strong className="text-slate-800">{name}</strong>
              </Fragment>
            ))}{' '}
            · {diaryReminderPhrase(note.reminder)} ·{' '}
            <Link href={responsiblesHref} className="text-link">
              mudar em Configurações
            </Link>
          </p>
        )}
        <Link href={fieldHref} className="button-ghost min-h-11">
          <Smartphone size={16} aria-hidden /> Abrir no modo de campo
        </Link>
      </TabHeader>
      {note?.kind === 'nobody' && (
        <p data-tour="diario-responsaveis" className="callout callout-warning mb-4">
          {DIARY_NOBODY_TEXT} Marque um responsável em{' '}
          <Link href={responsiblesHref} className="font-semibold underline underline-offset-4">
            Configurações da obra
          </Link>
          .
        </p>
      )}
      <DiaryEditor
        workId={workId}
        workName={work.name}
        initialDate={initialDate}
        settingsHref={`/obras/${workId}/configuracoes`}
        navTop="top-14"
        loginHref={`/login?redirect=${encodeURIComponent(`/obras/${workId}/diario`)}`}
      />
    </>
  );
}
