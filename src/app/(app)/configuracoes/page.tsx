import { SettingsManager } from '@/modules/configuracoes/settings-manager';
import { HelpNote } from '@/modules/layout/help-note';
export const metadata = { title: 'Configurações' };
export default function ConfiguracoesPage() {
  return (
    <>
      <p className="eyebrow">Administração</p>
      <h1 className="page-title">Configurações</h1>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
        <p className="text-sm text-slate-500">
          Takt de cada obra, papéis e acessos dos usuários, insumos e macrofluxo padrão do cronograma de suprimentos, o estado do banco e as
          versões do sistema.
        </p>
        <div data-tour="config-ajuda" className="inline-flex">
          <HelpNote title="Como funciona: configurações" compact>
            <p>
              <strong>Takt por obra</strong> define a duração padrão de cada vagão por sequência e, enquanto o primeiro vagão não é
              liberado, a data em que ele começa.
            </p>
            <p>
              <strong>Usuários e acessos</strong>: o convite cria o perfil com o papel escolhido. Na grade, cada linha é uma pessoa e cada
              coluna uma obra (ou um módulo, na visão Módulos): clique na célula para liberar ou revogar. Para várias pessoas de uma vez,
              marque a caixa ao lado dos nomes, escolha as obras e os módulos na barra que aparece (os dois podem ir no mesmo lote) e clique
              em Liberar ou Revogar. A grade pesquisa por nome ou e-mail, filtra por papel e por obra e ordena pelo cabeçalho. Quem é Admin
              herda o que o Gestor pode.
            </p>
            <p>
              <strong>Suprimentos</strong> (cronograma de suprimentos): o cadastro único dos insumos com o fluxo interno (EAP, alçadas,
              cotação e contrato, em dias úteis), os dias do fornecedor depois da assinatura e a fonte do número; o lead time próprio de uma
              obra; e os insumos de cada atividade padrão, que valem para todas as obras. Aparece para quem tem o módulo Suprimentos e para
              o admin. A exceção de uma obra só (acrescentar ou tirar um insumo ali) se faz no painel do bloco da Linha de Balanço.
            </p>
            <p>
              <strong>Macrofluxo padrão</strong>: as atividades padrão da ATR por etapa da obra e o de-para de cada obra, em que cada
              serviço da Linha de Balanço aponta para uma atividade padrão ou fica fora do padrão. A sugestão pelo nome só vale depois de
              confirmada; a obra entra no cronograma de suprimentos quando tem um serviço ligado.
            </p>
            <p>
              <strong>Banco de dados</strong> lista as migrações conhecidas e pergunta ao banco quais já estão aplicadas. As críticas fazem
              parte da leitura do planejamento: sem elas nenhuma tela carrega. As opcionais desligam só a funcionalidade correspondente.
            </p>
            <p>
              <strong>Versões do sistema</strong> lista cada publicação, da mais nova para a mais antiga, com o que mudou. A primeira linha
              é a versão em uso, a mesma que aparece na lateral, abaixo do menu: se depois de uma publicação a lateral ainda mostra o número
              antigo, a publicação não subiu. O número é V A.B.C: A muda em evoluções grandes (como troca de domínio), B em funcionalidade
              nova e C em correções e pequenas melhorias; ao subir um número, os da direita voltam a 1.
            </p>
          </HelpNote>
        </div>
      </div>
      <div className="mt-8">
        <SettingsManager />
      </div>
    </>
  );
}
