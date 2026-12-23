'use client';
import type { MouseEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import { workPath } from '@/shared/format';

export const CURTO_SECTIONS = [
  { id: 'planilha', label: 'Planilha da semana' },
  { id: 'fechamento', label: 'Fechamento' },
] as const;
export type CurtoSection = (typeof CURTO_SECTIONS)[number]['id'];
export const isCurtoSection = (value: string | undefined): value is CurtoSection => CURTO_SECTIONS.some(s => s.id === value);

/** O endereço de uma seção, levando junto a semana analisada da planilha (`?semana=AAAA-MM-DD`, 23/12/2026): ir ao
 * Fechamento e voltar pela aba reabre a planilha na semana em que a pessoa estava, e não na atual. Só a semana
 * atravessa; os outros parâmetros do endereço não passam de uma seção para a outra, como antes. Sem semana no
 * endereço (a semana atual), os dois endereços são os de sempre. O Fechamento não lê esse parâmetro: o seletor dele
 * continua próprio. */
export function sectionHref(base: string, section: CurtoSection, search: string): string {
  const week = new URLSearchParams(search).get('semana') ?? '';
  const params = new URLSearchParams();
  if (section !== 'planilha') params.set('secao', section);
  if (/^\d{4}-\d{2}-\d{2}$/.test(week)) params.set('semana', week);
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

/** Troca de seção sem o servidor: `pushState` entra no roteador do Next e atualiza o
 * `useSearchParams` de `CurtoPrazoSections`; Voltar e Avançar seguem funcionando, porque o popstate
 * é tratado pelo próprio Next. Clique do meio, Ctrl/Cmd/Shift+clique e "abrir em nova aba" ficam
 * com o `<a href>` real. Na seção já aberta não se empilha histórico. A semana sai do endereço da hora do
 * clique: a planilha a escreve com `replaceState`, e o Next só a repassa ao `useSearchParams` um instante depois. */
function switchSection(event: MouseEvent<HTMLAnchorElement>, base: string, section: CurtoSection, current: boolean) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (!current) window.history.pushState(null, '', sectionHref(base, section, window.location.search));
}

/** As duas seções da aba 4 na URL (`?secao=`), como o médio prazo faz: a planilha sozinha na página e o
 * fechamento (série do PPC, Pareto) à parte. O `Suspense` que o `useSearchParams` pede é o de
 * `CurtoPrazoSections`, que monta as duas telas onde esta barra aparece. */
export function SectionNav({ workId, section }: { workId: string; section: CurtoSection }) {
  const base = workPath(workId, 'curto-prazo');
  const search = useSearchParams().toString();
  return (
    <nav
      data-tour="curto-secoes"
      aria-label="Seções do curto prazo"
      className="inline-flex rounded-lg border border-slate-200 bg-slate-100/70 p-1"
    >
      {CURTO_SECTIONS.map(s => {
        const current = section === s.id;
        return (
          <a
            key={s.id}
            href={sectionHref(base, s.id, search)}
            onClick={event => switchSection(event, base, s.id, current)}
            aria-current={current ? 'page' : undefined}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-semibold transition-colors ${current ? 'bg-white text-primary-ink shadow-sm ring-1 ring-primary-ring' : 'text-slate-600 hover:text-slate-900'}`}
          >
            {s.label}
          </a>
        );
      })}
    </nav>
  );
}
