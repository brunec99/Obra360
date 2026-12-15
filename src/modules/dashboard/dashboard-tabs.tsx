import Link from 'next/link';
import { hasSectionAccess, type ModuleAccess } from '@/application/module-access';

/** As abas do Dashboard geral além de "Obras", na ordem em que aparecem. */
export type DashboardExtraTab = 'acessos' | 'estoque' | 'suprimentos';
export type DashboardTab = 'obras' | DashboardExtraTab;

const TABS: { key: DashboardTab; href: string; label: string; badge?: string }[] = [
  { key: 'obras', href: '/dashboard', label: 'Obras' },
  { key: 'estoque', href: '/dashboard/estoque', label: 'Estoque' },
  // 09/12/2026 entre Estoque e Acessos; 15/12/2026 a aba Compras virou Suprimentos (cronograma de suprimentos, regra 1).
  { key: 'suprimentos', href: '/dashboard/suprimentos', label: 'Suprimentos' },
  { key: 'acessos', href: '/dashboard/acessos', label: 'Acessos', badge: 'admin' },
];

/** Quais abas a pessoa vê, decididas uma a uma (30/11/2026): "Acessos" segue só do admin; "Estoque" é de quem tem
 * o módulo `estoque` liberado e "Suprimentos" (15/12/2026, antes "Compras"), de quem tem o módulo `compras` (admin e quem desenvolve
 * sempre têm). Lista vazia = a barra não é desenhada. */
export function dashboardTabsFor(access: ModuleAccess & { profile?: { role?: string } | null }): DashboardExtraTab[] {
  const tabs: DashboardExtraTab[] = [];
  if (hasSectionAccess('estoque', access)) tabs.push('estoque');
  if (hasSectionAccess('compras', access)) tabs.push('suprimentos');
  if (access.profile?.role === 'admin') tabs.push('acessos');
  return tabs;
}

/** Abas do Dashboard geral (15/11/2026, regra 1 do modelo "Aba Acessos no Dashboard geral"): "Obras" é a tela de
 * sempre (`/dashboard`), "Estoque" (`/dashboard/estoque`, 30/11/2026) põe o saldo dos almoxarifados lado a lado e
 * "Acessos" (`/dashboard/acessos`) mostra quem entrou no sistema, em quais módulos e por quanto tempo. `tabs` traz
 * as abas que a pessoa vê além de "Obras" (`dashboardTabsFor`, calculado na página do servidor); sem nenhuma, não
 * desenha nada, como era para quem não é admin. Sem estado: serve à tela do cliente e à página do servidor. */
export function DashboardTabs({ active, tabs }: { active: DashboardTab; tabs: readonly DashboardExtraTab[] }) {
  if (!tabs.length) return null;
  return (
    <div
      data-tour="acessos-abas"
      role="tablist"
      aria-label="Abas do Dashboard geral"
      className="mb-5 flex gap-1 overflow-x-auto border-b border-slate-200"
    >
      {TABS.filter(tab => tab.key === 'obras' || tabs.includes(tab.key)).map(tab => {
        const on = tab.key === active;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            role="tab"
            aria-selected={on}
            aria-current={on ? 'page' : undefined}
            className={`-mb-px inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3.5 py-2 text-sm font-semibold transition-colors ${
              on ? 'border-primary text-primary-ink' : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {tab.label}
            {tab.badge && (
              <span className="rounded-full border border-slate-200 bg-slate-100 px-1.5 text-[10px] font-bold text-slate-500">
                {tab.badge}
              </span>
            )}
          </Link>
        );
      })}
    </div>
  );
}
