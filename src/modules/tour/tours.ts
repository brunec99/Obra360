import { AGENT } from '../agente/agent-identity';
import { steps as acessos } from './pages/acessos';
import { steps as agenteAdmin } from './pages/agente-admin';
import { steps as campo } from './pages/campo';
import { steps as configuracoes } from './pages/configuracoes';
import { steps as curtoPrazo } from './pages/curto-prazo';
import { steps as custos } from './pages/custos';
import { steps as dashboard } from './pages/dashboard';
import { steps as dashboardGeral } from './pages/dashboard-geral';
import { steps as diario } from './pages/diario';
import { steps as dividas } from './pages/dividas';
import { steps as estoque } from './pages/estoque';
import { steps as estoqueGeral } from './pages/estoque-geral';
import { steps as suprimentosGeral } from './pages/suprimentos-geral';
import { steps as federacao } from './pages/federacao';
import { steps as ifc } from './pages/ifc';
import { steps as longoPrazo } from './pages/longo-prazo';
import { steps as medioPrazo } from './pages/medio-prazo';
import { steps as obraConfiguracoes } from './pages/obra-configuracoes';
import { steps as obras } from './pages/obras';
import { steps as prevision } from './pages/prevision';
import { steps as seguranca } from './pages/seguranca';
import { steps as histograma } from './pages/histograma';
import { steps as checklist } from './pages/checklist';
import { steps as produtividade } from './pages/produtividade';
import { steps as restricoes } from './pages/restricoes';
import { steps as terminalidade } from './pages/terminalidade';
import { steps as vagao } from './pages/vagao';
import { steps as planejamento } from './pages/vagoes';

/** Tour "Como usar esta tela" (botão "?" do cabeçalho): escurece a tela e destaca, um por vez, os botões e
 * campos dela, com a explicação ao lado. Cada tela tem o próprio arquivo em `pages/` (20/10/2026), para
 * as telas evoluírem sem disputar um arquivo só. Passo com alvo ausente na tela (papel sem permissão,
 * seção fechada, celular) é pulado sozinho; `tests/tour-targets.test.ts` confere que todo alvo existe. */
export interface TourStep {
  /** Valor do atributo `data-tour` do elemento a destacar. Omitido = passo introdutório central, sem alvo. */
  target?: string;
  title: string;
  body: string;
}

export type TourKey =
  | 'obras'
  | 'dashboard'
  | 'dashboardGeral'
  | 'acessos'
  | 'longoPrazo'
  | 'medioPrazo'
  | 'curtoPrazo'
  | 'custos'
  | 'terminalidade'
  | 'seguranca'
  | 'histograma'
  | 'produtividade'
  | 'diario'
  | 'estoque'
  | 'estoqueGeral'
  | 'suprimentosGeral'
  | 'checklist'
  | 'planejamento'
  | 'restricoes'
  | 'vagao'
  | 'ifc'
  | 'federacao'
  | 'prevision'
  | 'dividas'
  | 'obraConfiguracoes'
  | 'configuracoes'
  | 'agenteAdmin'
  | 'campo';

/** Fecho comum a todos os tours: aponta para o próprio botão, para a pessoa saber onde voltar. */
const CLOSING: TourStep = {
  target: 'ajuda',
  title: 'Sempre que precisar',
  body: 'Este botão refaz o tour da tela em que você estiver. Ele só explica: nada é alterado enquanto o tour está aberto.',
};
/** O agente de IA está em toda tela da obra (27/10/2026); fora da obra o alvo não existe e o passo é pulado.
 * Desde 08/11/2026 o admin tem a Claudia geral: o botão aparece em toda tela (lista de obras, Dashboard
 * geral, Configurações), então para ele o passo roda também fora da obra. O texto serve aos dois casos. */
const AGENT_STEP: TourStep = {
  target: 'agente',
  title: `${AGENT.name}, ${AGENT.tagline}`,
  body: `Abre a assistente de planejamento: ela lê o longo, o médio e o curto prazo da obra, aponta o que não bate entre os níveis e responde perguntas. Também propõe edições na planilha da semana (levar linhas, criar linhas do plano do mês, apontar), que só são gravadas quando você clica em "Aplicar". E tira dúvidas sobre o sistema: pergunte "como faço para…" ou "onde fica…" e ela responde pelo manual. Para administradores, a ${AGENT.name} fica em toda tela, também com Ctrl+J (⌘J no Mac): abre numa janela que não bloqueia a página, responde sobre qualquer obra, compara as obras e guarda as conversas em assuntos neste navegador.`,
};
const withClosing = (steps: TourStep[]) => [...steps, AGENT_STEP, CLOSING];

const pages: Record<TourKey, TourStep[]> = {
  obras,
  dashboard,
  dashboardGeral,
  acessos,
  longoPrazo,
  medioPrazo,
  curtoPrazo,
  custos,
  terminalidade,
  seguranca,
  histograma,
  produtividade,
  diario,
  estoque,
  estoqueGeral,
  suprimentosGeral,
  checklist,
  planejamento,
  restricoes,
  vagao,
  ifc,
  federacao,
  prevision,
  dividas,
  obraConfiguracoes,
  configuracoes,
  agenteAdmin,
  campo,
};
export const tours = Object.fromEntries(Object.entries(pages).map(([key, steps]) => [key, withClosing(steps)])) as Record<
  TourKey,
  TourStep[]
>;

export function resolveTourKey(pathname: string): TourKey | null {
  if (pathname === '/obras') return 'obras';
  // 15/11/2026: aba Acessos do Dashboard geral (só admin).
  if (pathname === '/dashboard/acessos') return 'acessos';
  // 30/11/2026: aba Estoque do Dashboard geral (para quem tem o módulo Estoque).
  if (pathname === '/dashboard/estoque') return 'estoqueGeral';
  // 15/12/2026: aba Suprimentos do Dashboard geral (cronograma de suprimentos, para quem tem o módulo Suprimentos), no
  // lugar da aba Compras de 09/12/2026; o endereço antigo só redireciona para ela.
  if (pathname === '/dashboard/suprimentos' || pathname === '/dashboard/compras') return 'suprimentosGeral';
  if (pathname === '/dashboard') return 'dashboardGeral';
  if (/^\/obras\/[^/]+\/dashboard$/.test(pathname)) return 'dashboard';
  if (/^\/obras\/[^/]+\/longo-prazo$/.test(pathname)) return 'longoPrazo';
  if (/^\/obras\/[^/]+\/medio-prazo$/.test(pathname)) return 'medioPrazo';
  if (/^\/obras\/[^/]+\/curto-prazo$/.test(pathname)) return 'curtoPrazo';
  // 19/12/2026: Controle de custos (2.1).
  if (/^\/obras\/[^/]+\/custos$/.test(pathname)) return 'custos';
  if (/^\/obras\/[^/]+\/terminalidade$/.test(pathname)) return 'terminalidade';
  if (/^\/obras\/[^/]+\/seguranca$/.test(pathname)) return 'seguranca';
  if (/^\/obras\/[^/]+\/histograma$/.test(pathname)) return 'histograma';
  if (/^\/obras\/[^/]+\/produtividade$/.test(pathname)) return 'produtividade';
  // 24/11/2026: Diário de Obra (3.4). O modo de campo (`/campo/diario`) é a mesma tela e tem os mesmos alvos.
  if (/^\/obras\/[^/]+\/diario$/.test(pathname)) return 'diario';
  if (/^\/campo\/diario\/?$/.test(pathname)) return 'diario';
  // 30/11/2026: Estoque (3.5). A bipagem é uma visão da mesma página.
  if (/^\/obras\/[^/]+\/estoque$/.test(pathname)) return 'estoque';
  if (/^\/obras\/[^/]+\/checklist$/.test(pathname)) return 'checklist';
  if (/^\/obras\/[^/]+\/vagoes$/.test(pathname)) return 'planejamento';
  if (/^\/obras\/[^/]+\/restricoes$/.test(pathname)) return 'restricoes';
  if (/^\/obras\/[^/]+\/vagoes\/[^/]+$/.test(pathname)) return 'vagao';
  if (/^\/obras\/[^/]+\/ifc$/.test(pathname)) return 'ifc';
  if (/^\/obras\/[^/]+\/federacao$/.test(pathname)) return 'federacao';
  if (/^\/obras\/[^/]+\/importar$/.test(pathname)) return 'prevision';
  if (/^\/obras\/[^/]+\/dividas$/.test(pathname)) return 'dividas';
  if (/^\/obras\/[^/]+\/configuracoes$/.test(pathname)) return 'obraConfiguracoes';
  if (pathname === '/configuracoes') return 'configuracoes';
  if (pathname === '/configuracoes/agente') return 'agenteAdmin';
  if (/^\/campo\/terminalidade\/?$/.test(pathname)) return 'campo';
  return null;
}
