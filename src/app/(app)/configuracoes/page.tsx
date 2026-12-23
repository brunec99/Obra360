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
          Classes de usuário, papéis e acessos dos usuários, insumos e macrofluxo padrão do cronograma de suprimentos, o estado do banco e
          as versões do sistema.
        </p>
        <div data-tour="config-ajuda" className="inline-flex">
          <HelpNote title="Como funciona: configurações" compact>
            <p>
              <strong>Classes de usuário</strong>: uma classe é um conjunto de módulos e permissões (como &quot;Concluir apontamentos&quot;)
              definido uma vez, no quadro &quot;Classes de usuário&quot;. Toda pessoa que não é admin tem ao menos uma classe e abre a soma
              das classes dela, em todas as obras liberadas para ela; não há mais módulo liberado pessoa a pessoa. Marcar ou desmarcar um
              módulo na classe fica pendente até Salvar alterações, e a barra mostra antes quem ganha e quem perde (descontando quem
              continua com o módulo por outra classe); salvo, vale na hora para todos da classe. Uma classe só se exclui quando ninguém a
              tem. Os avisos por e-mail (lista de presença, embargo do checklist, divergência de nota e empresa sem ligação com o Sienge)
              não entram nas classes: ficam por pessoa, na visão Classes da grade.
            </p>
            <p>
              <strong>Usuários e acessos</strong>: o cadastro cria o perfil com o papel e ao menos uma classe. Na grade, cada linha é uma
              pessoa; na visão Obras, cada coluna é uma obra; na visão Classes, uma classe (e, nas últimas colunas, os avisos por e-mail); a
              visão Acesso final mostra, só para leitura, os módulos que cada pessoa abre e de qual classe vem cada um. Clique na célula
              para liberar ou revogar; a última classe de alguém não sai com um clique (dê outra antes). Quem ainda não recebeu classe
              depois da troca aparece como &quot;Acesso anterior&quot;, com o acesso de antes e uma sugestão de classe para aplicar. Para
              várias pessoas de uma vez, marque a caixa ao lado dos nomes, escolha obras, classes e avisos na barra que aparece (podem ir no
              mesmo lote) e clique em Liberar ou Revogar. A grade pesquisa por nome ou e-mail, filtra por papel, por obra e por classe e
              ordena pelo cabeçalho. O papel continua por pessoa: a classe diz quais telas ela abre; o papel, se ela edita. Quem é Admin
              herda o que o Gestor pode, vê todos os módulos sem classe e só recebe os avisos marcados.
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
