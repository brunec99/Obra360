import { WorkResources, WorkSettingsHeader } from '@/modules/configuracoes/work-resources';
import { WeekNumbering } from '@/modules/configuracoes/week-numbering';
import { WorkLocation } from '@/modules/configuracoes/work-location';
import { WorkLocals } from '@/modules/configuracoes/work-locals';
import { SiengeLink } from '@/modules/configuracoes/sienge-link';
import { DailyResponsibles } from '@/modules/configuracoes/daily-responsibles';
import { TerminalityCatalogs } from '@/modules/configuracoes/terminality-catalogs';
import { DeleteWork } from '@/modules/configuracoes/delete-work';

export const metadata = { title: 'Configurações da obra' };

/** Um cabeçalho só para a página; abaixo dele, as seções: quem executa, a semana 1, o local da obra
 * (previsão do tempo nos PDFs), os locais da obra (coluna Local do curto prazo e Linha de Balanço),
 * o empreendimento do Sienge de onde vem o orçamento da visão Custos, os responsáveis pelo Diário de Obra (lembrete
 * por e-mail às 10h e às 15h, 20/12/2026; o alto da aba 3.4 chega aqui por `#diario-responsaveis`), os cadastros da
 * terminalidade (pavimentos e unidades, tipos de pendência e responsáveis ATR) e, só para administradores, a exclusão
 * da obra. */
export default async function Page({ params }: { params: Promise<{ obraId: string }> }) {
  const { obraId } = await params;
  return (
    <div className="space-y-6">
      <WorkSettingsHeader key={`header-${obraId}`} workId={obraId} />
      <WorkResources key={obraId} workId={obraId} />
      <WeekNumbering key={`semana-${obraId}`} workId={obraId} />
      <WorkLocation key={`local-${obraId}`} workId={obraId} />
      <WorkLocals key={`locais-${obraId}`} workId={obraId} />
      <SiengeLink key={`sienge-${obraId}`} workId={obraId} />
      <DailyResponsibles key={`diario-responsaveis-${obraId}`} workId={obraId} />
      <TerminalityCatalogs key={`terminalidade-${obraId}`} workId={obraId} />
      <DeleteWork key={`excluir-${obraId}`} workId={obraId} />
    </div>
  );
}
