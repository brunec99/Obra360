'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { BarChart3, Boxes, ExternalLink, Layers, Wallet, RefreshCw, Settings2 } from 'lucide-react';
import { useDeveloper, useModules, usePlanningBase } from '@/modules/planejamento/planning-provider';
import { hasSectionAccess } from '@/application/module-access';
import { workPath } from '@/shared/format';
import { FVS_URL } from '@/domain/fvs';

/** As telas da obra e o menu (12/11/2026, a pedido do usuário): o dashboard (0) no topo e os grupos numerados —
 * 1 Prazo, 2 Custo (desde 19/12/2026, com o 2.1, Controle de custos), 3 Controles de obra (até o 3.5, Estoque, de
 * 30/11/2026, e o 3.6, FVS, link para o sistema à parte, de 01/12/2026), 4 SST —, com as telas em 1.1, 1.2 … 4.2.
 * `number` é esse código: aparece no menu, na faixa do celular e no cabeçalho de cada tela ("Aba 1.3"). Até
 * 11/11/2026 as abas tinham número corrido (1 longo, 2 vagões, 3 médio, 4 curto, 5 terminalidade, 6 segurança, 7
 * histograma, 8 produtividade, 9 checklist); comentários e documentos antigos ainda usam esses números. Até
 * 18/12/2026, antes do grupo Custo, os Controles de obra eram o grupo 2 (2.1 a 2.6) e a SST, o 3 (3.1 e 3.2).
 * O planejamento de vagão (antiga aba 2) saiu do menu (`menu: false`): abre por dentro do longo prazo e
 * leva o código dele. O Quadro de Restrições (1.4) é o Kanban que era a "Lista de pendência" da aba 2. */
export const WORK_TABS = [
  // Aberto a todos (não está em RESTRICTED_SECTIONS); cada quadro só aparece para quem pode abrir o módulo dele.
  {
    section: 'dashboard',
    group: 'geral',
    number: '0',
    short: 'Dashboard',
    label: 'Dashboard da obra',
    hint: 'Visão geral · Filtros · PDF',
  },
  {
    section: 'longo-prazo',
    group: 'prazo',
    number: '1.1',
    short: 'Longo prazo',
    label: 'Cronograma de longo prazo',
    hint: 'Linha de balanço · Fluxos · Medições',
  },
  // Fora do menu desde 12/11/2026: abre pelo botão "Planejamento de vagão" do longo prazo.
  {
    section: 'vagoes',
    group: 'prazo',
    menu: false,
    number: '1.1',
    short: 'Vagões',
    label: 'Planejamento de vagão',
    hint: 'Períodos de takt · Atividades · Liberações',
  },
  {
    section: 'medio-prazo',
    group: 'prazo',
    number: '1.2',
    short: 'Médio prazo',
    label: 'Cronograma de médio prazo',
    hint: 'Gantt · Recursos · Linha de base',
  },
  {
    section: 'curto-prazo',
    group: 'prazo',
    number: '1.3',
    short: 'Curto prazo',
    label: 'Cronograma de curto prazo',
    hint: 'Planilha semanal · PPC · Causas',
  },
  // O Kanban de cards com prazo, conversa e checklists (10/11/2026), com item próprio desde 12/11/2026.
  {
    section: 'restricoes',
    group: 'prazo',
    number: '1.4',
    short: 'Restrições',
    label: 'Quadro de Restrições',
    hint: 'Kanban · Prazos · Conversa',
  },
  // 19/12/2026: orçado, realizado e tendência de cada pacote da Linha de Balanço, com o Sienge. Liberado por pessoa.
  {
    section: 'custos',
    group: 'custo',
    number: '2.1',
    short: 'Custos',
    label: 'Controle de custos',
    hint: 'Orçado · Realizado · Tendência',
  },
  {
    section: 'terminalidade',
    group: 'controles',
    number: '3.1',
    short: 'Terminalidade',
    label: 'Terminalidade',
    hint: 'Pendências por apartamento · Fotos',
  },
  {
    section: 'histograma',
    group: 'controles',
    number: '3.2',
    short: 'Histograma',
    label: 'Histograma de mão de obra',
    hint: 'Efetivo diário · Empresa · Função',
  },
  {
    section: 'produtividade',
    group: 'controles',
    number: '3.3',
    short: 'Produtividade',
    label: 'Controle de produtividade',
    hint: 'Serviço · Equipe · Produção por homem-dia',
  },
  // 24/11/2026: o diário do dia, preenchido aqui e enviado ao Sienge por botão. Liberado por pessoa.
  {
    section: 'diario',
    group: 'controles',
    number: '3.4',
    short: 'Diário',
    label: 'Diário de Obra',
    hint: 'Clima · Atividades · Envio ao Sienge',
  },
  // 30/11/2026: o almoxarifado da obra, com a posição lida do Sienge. Liberado por pessoa.
  {
    section: 'estoque',
    group: 'controles',
    number: '3.5',
    short: 'Estoque',
    label: 'Estoque',
    hint: 'Almoxarifado · Saldo do Sienge · Análises',
  },
  // Liberadas por pessoa desde 12/11/2026 (antes, abertas a todos para consulta); TST e admin gravam.
  {
    section: 'seguranca',
    group: 'sst',
    number: '4.1',
    short: 'Segurança',
    label: 'Segurança do trabalho',
    nav: 'Vistoria de segurança',
    hint: 'Vistorias dos TSTs · Fotos',
  },
  {
    section: 'checklist',
    group: 'sst',
    number: '4.2',
    short: 'Checklist',
    label: 'Checklist de equipamentos',
    hint: 'Diário · Semanal · Mensal',
  },
] as const;

/** Grupos do menu da obra: o dashboard sozinho no topo, depois os quatro grupos numerados (o Custo, 2, desde 19/12/2026). */
export const WORK_GROUPS = [
  { id: 'geral', number: null, label: null },
  { id: 'prazo', number: 1, label: 'Prazo' },
  { id: 'custo', number: 2, label: 'Custo' },
  { id: 'controles', number: 3, label: 'Controles de obra' },
  { id: 'sst', number: 4, label: 'SST' },
] as const;

/** A FVS (01/12/2026): o sistema de Fichas de Verificação de Serviço fica à parte, no Hub de Engenharia do Thiago, com
 * o mesmo login do Portal. O item fecha o grupo 3 · Controles de obra e abre a FVS numa aba nova; quem usou a FVS
 * há pouco naquele navegador entra direto, quem não usou passa pelo Portal. Fica visível a todos: a liberação por
 * pessoa da FVS é do Portal, não do Obra 360. Não é uma aba do Obra 360 (fora de WORK_TABS, sem rota nem
 * cabeçalho "Aba 3.6"). */
export const FVS_ITEM = { number: '3.6', label: 'FVS', hint: 'Fichas · NCs · PQT', href: FVS_URL } as const;

/** Telas de apoio: alimentam as abas, mas não são um nível de planejamento. */
export const SUPPORT = [
  { section: 'federacao', label: 'Modelo federado', Icon: Layers },
  { section: 'ifc', label: 'Arquivos IFC', Icon: Boxes },
  { section: 'dividas', label: 'Dívidas', Icon: Wallet },
  { section: 'importar', label: 'Integrações', Icon: RefreshCw },
  { section: 'configuracoes', label: 'Configurações da obra', Icon: Settings2 },
];

/** Dashboard geral (04/11/2026, regras 1 e 2 do modelo "Dashboard geral e escalas de tempo"): item em
 * Empreendimentos, abaixo de Obras, para quem tem duas obras ou mais (com uma só não há o que comparar) e
 * sempre para admin e desenvolvedor. Fica aqui, no cliente, para acender quando é a página aberta. */
export const canComparePortfolio = (workCount: number, role: string | undefined, developer: boolean) =>
  developer || role === 'admin' || workCount >= 2;

export function PortfolioLink() {
  const pathname = usePathname();
  // Só obras e o perfil de quem abriu: sai pela base, sem esperar a carga completa (22/12/2026).
  const context = usePlanningBase();
  const developer = useDeveloper();
  if (context.state !== 'ready') return null;
  const { data } = context.planning;
  const actor = data.users.find(u => u.id === context.actorId);
  // A mesma contagem do botão "Comparar obras" da lista: as obras liberadas que existem.
  const works = data.works.filter(w => actor?.workIds.includes(w.id)).length;
  if (!canComparePortfolio(works, actor?.role, developer)) return null;
  const active = pathname === '/dashboard';
  return (
    <Link
      href="/dashboard"
      aria-current={active ? 'page' : undefined}
      className={`relative flex items-start gap-3 rounded-lg px-3 py-2 transition-colors ${active ? 'bg-white/12 shadow-sm ring-1 ring-white/10 before:absolute before:top-1/2 before:-left-3 before:h-6 before:w-1 before:-translate-y-1/2 before:rounded-r-full before:bg-brand-300' : 'hover:bg-white/6'}`}
    >
      <BarChart3 size={17} aria-hidden className="mt-0.5 shrink-0 text-brand-300" />
      <span className="min-w-0">
        <span className={`block text-sm font-medium leading-snug ${active ? 'text-white' : 'text-brand-50/90'}`}>Dashboard geral</span>
        <span className={`block truncate text-xs leading-4 ${active ? 'text-brand-200' : 'text-brand-300/75'}`}>
          Todas as obras · Comparativos
        </span>
      </span>
    </Link>
  );
}

/** Empresas da lista de presença sem ligação com o Sienge (14/12/2026, regra 6 do modelo "empresa sem ligação"): o
 * número âmbar no item 3.4, só para o administrador (é ele quem liga, no Diário de Obra → "Ligações com o Sienge"). O
 * agendador do servidor mantém a contagem; aqui é uma leitura leve por obra e por troca de tela, que a lateral e a
 * faixa do celular dividem (`UNLINKED_REUSE_MS`). O coringa não zera o número; ligar zera. Falha não mostra nada. */
const UNLINKED_REUSE_MS = 10_000;
const unlinkedReads = new Map<string, { at: number; value: Promise<number> }>();
function readUnlinkedCount(workId: string): Promise<number> {
  const hit = unlinkedReads.get(workId);
  if (hit && Date.now() - hit.at < UNLINKED_REUSE_MS) return hit.value;
  const value = fetch(`/api/diario/sem-ligacao?workId=${encodeURIComponent(workId)}`, { cache: 'no-store' })
    .then(res => (res.ok ? res.json() : null))
    .then((body: { count?: unknown } | null) => (typeof body?.count === 'number' && body.count > 0 ? body.count : 0))
    .catch(() => 0);
  unlinkedReads.set(workId, { at: Date.now(), value });
  return value;
}
const safeDecode = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};
function useUnlinkedCount(workId: string | undefined, enabled: boolean): number {
  const pathname = usePathname();
  const [read, setRead] = useState<{ workId: string; count: number } | null>(null);
  useEffect(() => {
    if (!workId || !enabled) return;
    let alive = true;
    readUnlinkedCount(safeDecode(workId)).then(count => {
      if (alive) setRead({ workId, count });
    });
    return () => {
      alive = false;
    };
  }, [workId, enabled, pathname]);
  return enabled && read && read.workId === workId ? read.count : 0;
}

/** O número âmbar do item 3.4 (ver `useUnlinkedCount`). */
function UnlinkedBadge({ count, spaced = true }: { count: number; spaced?: boolean }) {
  if (count <= 0) return null;
  const text = `${count} ${count === 1 ? 'empresa' : 'empresas'} da lista de presença sem ligação com o Sienge`;
  return (
    <span
      role="img"
      aria-label={text}
      title={text}
      className={`${spaced ? 'ml-1.5 ' : ''}inline-grid h-4 min-w-4 shrink-0 place-items-center rounded-full bg-amber-400 px-1 align-[1px] text-[10px] font-bold leading-none tabular-nums text-amber-950`}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

function useWork() {
  const pathname = usePathname();
  // O menu só lê o nome da obra e o papel de quem abriu: a base basta (22/12/2026). Antes o nome da obra e
  // o número do item 3.4 esperavam o planejamento inteiro.
  const context = usePlanningBase();
  const developer = useDeveloper();
  const modules = useModules();
  // Fora do desenvolvimento, só as seções abertas a todos e os módulos liberados para a pessoa;
  // o número é o da aba, mesmo quando uma aba do meio está escondida.
  const tabs = WORK_TABS.filter(t => hasSectionAccess(t.section, { developer, modules }));
  const support = SUPPORT.filter(s => hasSectionAccess(s.section, { developer, modules }));
  const workId = pathname.match(/^\/obras\/([^/]+)/)?.[1];
  const work = workId && context.state === 'ready' ? context.planning.data.works.find(w => w.id === decodeURIComponent(workId)) : undefined;
  const isActive = (section: string) => {
    const href = workPath(workId ?? '', section);
    return pathname === href || pathname.startsWith(`${href}/`);
  };
  // O vagão não tem item próprio: com ele aberto, acende o longo prazo, de onde ele se abre.
  const menu = tabs.filter(t => !('menu' in t));
  const activeSection = menu.find(t => isActive(t.section))?.section ?? (isActive('vagoes') ? 'longo-prazo' : undefined);
  const admin = context.state === 'ready' && context.planning.data.users.find(u => u.id === context.actorId)?.role === 'admin';
  const unlinked = useUnlinkedCount(workId, admin && menu.some(t => t.section === 'diario'));
  return {
    workId,
    work,
    isActive: (section: string) => (menu.some(t => t.section === section) ? section === activeSection : isActive(section)),
    tabs: menu,
    support,
    /** O número do item 3.4 (só o administrador; zero = nada a mostrar). */
    unlinked,
  };
}

export function WorkNav() {
  const { workId, work, isActive, tabs, support, unlinked } = useWork();
  if (!workId) return null;
  return (
    <div data-tour="work-nav">
      <p className="nav-label mb-1.5 mt-6 truncate px-3" title={work?.name}>
        {work ? work.name : 'Obra'}
      </p>
      {WORK_GROUPS.map(group => {
        const items = tabs.filter(t => t.group === group.id);
        const external = group.id === 'controles';
        if (!items.length && !external) return null;
        return (
          <div key={group.id}>
            {group.label && (
              <p className="nav-label mb-1.5 mt-5 px-3">
                {group.number} · {group.label}
              </p>
            )}
            <ol className="space-y-0.5">
              {items.map(tab => {
                const { section, hint, number } = tab;
                const active = isActive(section);
                return (
                  <li key={section}>
                    <Link
                      href={workPath(workId, section)}
                      aria-current={active ? 'page' : undefined}
                      // O item aceso ganha o fundo claro e um traço na borda do menu, como no Takt Hub: dá
                      // para achar "onde estou" de relance.
                      className={`relative flex items-start gap-3 rounded-lg px-3 py-2 transition-colors ${active ? 'bg-white/12 shadow-sm ring-1 ring-white/10 before:absolute before:top-1/2 before:-left-3 before:h-6 before:w-1 before:-translate-y-1/2 before:rounded-r-full before:bg-brand-300' : 'hover:bg-white/6'}`}
                    >
                      <span
                        aria-hidden
                        className={`mt-0.5 grid h-5 min-w-7 shrink-0 place-items-center rounded-md px-1 text-xs font-bold tabular-nums ${active ? 'bg-brand-300 text-brand-950' : 'bg-white/10 text-brand-200'}`}
                      >
                        {number}
                      </span>
                      <span className="min-w-0">
                        <span className={`block text-sm font-semibold leading-snug ${active ? 'text-white' : 'text-brand-50/90'}`}>
                          {'nav' in tab ? tab.nav : tab.label}
                          {section === 'diario' && <UnlinkedBadge count={unlinked} />}
                        </span>
                        <span className={`block truncate text-xs leading-4 ${active ? 'text-brand-200' : 'text-brand-300/75'}`}>
                          {hint}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
              {external && (
                <li>
                  <a
                    href={FVS_ITEM.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${FVS_ITEM.label}: fichas de verificação de serviço (abre a FVS em nova aba)`}
                    className="relative flex items-start gap-3 rounded-lg px-3 py-2 transition-colors hover:bg-white/6"
                  >
                    <span
                      aria-hidden
                      className="mt-0.5 grid h-5 min-w-7 shrink-0 place-items-center rounded-md bg-white/10 px-1 text-xs font-bold tabular-nums text-brand-200"
                    >
                      {FVS_ITEM.number}
                    </span>
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 text-sm font-semibold leading-snug text-brand-50/90">
                        {FVS_ITEM.label}
                        <ExternalLink size={13} aria-hidden className="text-brand-300/80" />
                      </span>
                      <span className="block truncate text-xs leading-4 text-brand-300/75">{FVS_ITEM.hint}</span>
                    </span>
                  </a>
                </li>
              )}
            </ol>
          </div>
        );
      })}
      <p className="nav-label mb-1.5 mt-6 px-3">Apoio</p>
      <div className="space-y-0.5">
        {support.map(({ section, label, Icon }) => {
          const active = isActive(section);
          return (
            <Link
              key={section}
              href={workPath(workId, section)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex items-center gap-3 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${active ? 'bg-white/12 text-white before:absolute before:top-1/2 before:-left-3 before:h-5 before:w-1 before:-translate-y-1/2 before:rounded-r-full before:bg-brand-300' : 'text-brand-100/80 hover:bg-white/6 hover:text-white'}`}
            >
              <Icon size={15} className={`shrink-0 ${active ? 'text-brand-300' : 'text-brand-300/70'}`} />
              {label}
            </Link>
          );
        })}
      </div>
    </div>
  );
}

/** No celular a lateral vira a gaveta do menu; as quatro abas também ficam numa faixa rolável sob
 * o cabeçalho, para a troca de nível não exigir abrir o menu. */
export function WorkTabsMobile() {
  const { workId, isActive, tabs, unlinked } = useWork();
  const strip = useRef<HTMLElement>(null);
  const pathname = usePathname();
  // A aba aberta rola para a vista: no celular o curto prazo, por muito tempo a única liberada, ficava
  // fora da tela à direita e a faixa parecia não marcar onde se está.
  useEffect(() => {
    const active = strip.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (active && strip.current) strip.current.scrollLeft = active.offsetLeft - 12;
  }, [pathname]);
  if (!workId) return null;
  return (
    <nav
      ref={strip}
      aria-label="Abas da obra"
      className="custom-scrollbar flex shrink-0 gap-1 overflow-x-auto border-b border-slate-200 bg-white/90 px-3 py-2 backdrop-blur md:hidden"
    >
      {tabs.map(({ section, short, number }) => {
        const active = isActive(section);
        return (
          <Link
            key={section}
            href={workPath(workId, section)}
            aria-current={active ? 'page' : undefined}
            className={`flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold ${active ? 'bg-primary-soft text-primary-ink ring-1 ring-primary-ring' : 'text-slate-600'}`}
          >
            <span
              aria-hidden
              className={`grid h-5 min-w-5 place-items-center rounded-md px-1 text-xs tabular-nums ${active ? 'bg-primary text-white' : 'bg-slate-100 text-slate-500'}`}
            >
              {number}
            </span>
            {short}
            {section === 'diario' && <UnlinkedBadge count={unlinked} spaced={false} />}
          </Link>
        );
      })}
    </nav>
  );
}
