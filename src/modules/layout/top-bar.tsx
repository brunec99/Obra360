'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { usePlanning, usePlanningBase } from '@/modules/planejamento/planning-provider';
import { SUPPORT, WORK_TABS } from '@/modules/layout/work-nav';
import { workPath } from '@/shared/format';

type Crumb = { label: string; href?: string };

/** A trilha "Obras › obra › aba" sai do endereço e do planejamento já carregado: nenhuma tela
 * precisa declarar a própria. O nome da obra vem da base (`usePlanningBase`, 22/12/2026), que chega
 * bem antes da carga completa; até ela chegar, a obra aparece só como "Obra". O número do vagão
 * continua vindo da carga completa: até lá, o último item da trilha é só "Vagão". */
function useCrumbs(): Crumb[] {
  const pathname = usePathname();
  const context = usePlanningBase();
  const full = usePlanning();
  // A obra abre na mesma aba que o cartão da lista de obras: o dashboard (aba 0, 04/11/2026).
  const landing = 'dashboard';
  const data = context.state === 'ready' ? context.planning.data : undefined;
  if (pathname.startsWith('/configuracoes')) return [{ label: 'Configurações' }];
  // Dashboard geral (04/11/2026): fora das obras, ao lado da lista de obras no menu.
  if (pathname === '/dashboard') return [{ label: 'Obras', href: '/obras' }, { label: 'Dashboard geral' }];
  const match = pathname.match(/^\/obras\/([^/]+)(?:\/([^/]+))?(?:\/([^/]+))?/);
  if (!match) return [{ label: 'Obras' }];
  const workId = decodeURIComponent(match[1]);
  const [, , section, child] = match;
  const work = data?.works.find(w => w.id === workId);
  const crumbs: Crumb[] = [
    { label: 'Obras', href: '/obras' },
    { label: work?.name ?? 'Obra', href: section && section !== landing ? workPath(workId, landing) : undefined },
  ];
  const tab = WORK_TABS.find(t => t.section === section) ?? SUPPORT.find(s => s.section === section);
  if (tab) crumbs.push({ label: 'short' in tab ? tab.short : tab.label, href: child ? workPath(workId, section) : undefined });
  if (section === 'vagoes' && child) {
    const wagons = full.state === 'ready' ? full.planning.data.wagons : undefined;
    const wagon = wagons?.find(w => w.id === decodeURIComponent(child));
    crumbs.push({ label: wagon ? `Vagão ${String(wagon.number).padStart(2, '0')}` : 'Vagão' });
  }
  return crumbs;
}

/** O quadro do conteúdo de toda tela logada. Desde 10/12/2026 não tem teto de largura: o conteúdo ocupa a
 * janela inteira em qualquer tela (antes eram 1600 px, e só o curto prazo ia de borda a borda), para o
 * monitor grande e a TV mostrarem mais cronograma, tabela e gráfico em vez de margem branca. */
export function AppMain({ children }: { children: React.ReactNode }) {
  return (
    <main id="main" className="w-full flex-1 p-4 sm:p-5 md:p-8">
      {children}
    </main>
  );
}

/** Cabeçalho fixo, translúcido, como o do Takt Hub: a trilha diz onde se está e os atalhos (modo
 * reunião, ajuda) ficam à mão em telas longas sem roubar espaço. No celular só a página atual
 * aparece na trilha; o resto está no menu. */
export function TopBar({ start, end }: { start?: React.ReactNode; end?: React.ReactNode }) {
  const crumbs = useCrumbs();
  return (
    <header className="sticky top-0 z-30 shrink-0 border-b border-slate-200/80 bg-white/80 backdrop-blur supports-[backdrop-filter]:bg-white/70">
      <div className="flex h-14 w-full items-center gap-3 px-3 sm:px-5 md:px-8">
        {start}
        <nav aria-label="Trilha" className="min-w-0 flex-1">
          <ol className="flex items-center gap-1.5 truncate text-sm text-slate-500">
            {crumbs.map((crumb, index) => {
              const last = index === crumbs.length - 1;
              return (
                <li key={`${crumb.label}-${index}`} className={`min-w-0 items-center gap-1.5 ${last ? 'flex' : 'hidden sm:flex'}`}>
                  {index > 0 && <ChevronRight aria-hidden size={14} className="hidden shrink-0 text-slate-300 sm:block" />}
                  {crumb.href && !last ? (
                    <Link href={crumb.href} className="truncate transition-colors hover:text-primary">
                      {crumb.label}
                    </Link>
                  ) : (
                    <span aria-current={last ? 'page' : undefined} className="truncate font-semibold text-primary-ink">
                      {crumb.label}
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
        {end && <div className="flex shrink-0 items-center gap-1">{end}</div>}
      </div>
    </header>
  );
}
