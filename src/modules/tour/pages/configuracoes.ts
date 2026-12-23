import type { TourStep } from '../tours';

/** Tour das Configurações do sistema. 15/12/2026 (cronograma de suprimentos): os passos dos cadastros novos, na ordem
 * da tela (insumos e lead times `config-suprimentos-insumos`, insumos por atividade `config-suprimentos-receita`,
 * macrofluxo padrão `config-macrofluxo` e o de-para por obra `config-de-para`), que aparecem para o admin e para quem
 * tem o módulo Suprimentos; sem eles na tela, os passos são pulados. 20/12/2026 (classes de usuário): o quadro das
 * classes (`config-classes`, `config-classes-new`, `config-classes-cell`, `config-classes-save`, este só com alteração
 * pendente) e a grade com as visões Obras, Classes e Acesso final (`config-user-classes`, `config-user-notices`,
 * `config-user-final`), no lugar da antiga visão Módulos; os passos de uma visão fechada são pulados. */
export const steps: TourStep[] = [
  {
    title: 'Configurações',
    body: 'Tela restrita a administradores: as classes de usuário (o que cada uma abre), cadastro de usuários, quem aguarda liberação, papéis, obras e classes de cada pessoa, os cadastros do cronograma de suprimentos, o estado do banco de dados e o histórico de versões. Quem tem o módulo Suprimentos, sem ser administrador, vê só os cadastros do cronograma de suprimentos.',
  },
  {
    target: 'config-ajuda',
    title: 'Como funciona',
    body: 'Abre o resumo das regras desta tela: classes de usuário, cadastro e acessos, e a diferença entre migrações críticas e opcionais. Fecha com Esc ou clicando fora.',
  },
  {
    target: 'config-restrito',
    title: 'Acesso restrito',
    body: 'Seu papel não é de administrador, então esta tela não mostra nada. Peça a um administrador para mudar seu papel, suas obras ou suas classes.',
  },
  {
    target: 'config-classes',
    title: 'Classes de usuário',
    body: 'Uma classe é um conjunto de módulos e permissões (como "Concluir apontamentos") definido uma vez, por exemplo "Engenharia da obra" ou "Suprimentos". Toda pessoa que não é admin tem ao menos uma classe e abre a soma das classes dela, em todas as obras liberadas para ela. Não há mais módulo liberado pessoa a pessoa: para um caso fora do padrão, crie uma classe complementar e some à principal. Os avisos por e-mail não entram nas classes; ficam por pessoa, na grade abaixo.',
  },
  {
    target: 'config-classes-new',
    title: 'Nova classe',
    body: 'Cria uma classe com nome (sem repetir outro) e, se quiser, descrição. Para partir de uma classe parecida, use Duplicar e ajuste as marcas. Uma classe só se exclui quando ninguém a tem: o botão diz quantos são, e o filtro de classe da grade mostra quem.',
  },
  {
    target: 'config-classes-cell',
    title: 'O que a classe abre',
    body: 'Cada célula cruza uma classe com um módulo ou uma permissão: clique para marcar ou desmarcar. A mudança fica pendente (tracejada) até você clicar em Salvar alterações; antes disso, nada muda para ninguém.',
  },
  {
    target: 'config-classes-save',
    title: 'Salvar alterações',
    body: 'Aparece com alteração pendente e diz antes quem ganha e quem perde cada módulo, descontando quem continua com ele por outra classe. Salvo, vale na hora para todos da classe.',
  },
  {
    target: 'config-requests',
    title: 'Aguardando liberação',
    body: 'Aparece quando há alguém sem obra liberada ou sem classe. Desde 01/12/2026 a entrada é só pelo Portal Inteligência: quem o Portal libera e ainda não tinha cadastro entra sozinho, como consulta, sem obra e sem classe, e não vê nada até você liberar as obras e dar ao menos uma classe na grade abaixo. Quem não deve usar o Obra 360 se revoga no Portal.',
  },
  {
    target: 'config-invite',
    title: 'Cadastrar usuário',
    body: 'Para a pessoa já chegar com papel e classe. Informe o e-mail (o nome é opcional), escolha o papel e ao menos uma classe e clique em Cadastrar: ela entra pelo Portal Inteligência com esse e-mail, e nenhum e-mail é enviado. As obras se liberam na grade. O Obra 360 precisa estar liberado para ela no Portal.',
  },
  {
    target: 'config-invite-role',
    title: 'Papel',
    body: 'Consulta só vê; TST (técnico de segurança do trabalho) lança e finaliza apontamentos na aba 4.1 e consulta o resto; Planejador edita o planejamento; Gestor também cadastra obras, libera vagão em caráter excepcional e reabre vagão terminal; Admin, além disso, usa esta tela e também lança na aba 4.1. Dá para trocar depois, na grade.',
  },
  {
    target: 'config-invite-classes',
    title: 'Classes do cadastro',
    body: 'Marque ao menos uma classe: é dela que vêm os módulos que a pessoa abre. Com duas ou mais, ela recebe a soma. Para o Admin o campo some, porque ele vê todos os módulos sem classe.',
  },
  {
    target: 'config-users',
    title: 'Usuários e acessos',
    body: 'Uma grade com uma linha por pessoa, em ordem alfabética, e uma coluna por obra, por classe ou por módulo, conforme a visão. O que se muda aqui vale na hora, sem botão de salvar. Ao lado do nome, "Sem classe" marca quem não abre nenhum módulo e "Acesso anterior" quem ainda não recebeu classe depois da troca.',
  },
  {
    target: 'config-users-filters',
    title: 'Pesquisar e filtrar',
    body: 'Pesquise pelo nome ou pelo e-mail (sem diferença de acento) e filtre por papel, por obra ou por classe; "Sem obra liberada" e "Sem classe" mostram quem ainda não vê nada, e "Acesso anterior (a conferir)", quem falta passar para as classes. Clique em Usuário ou em Papel, no cabeçalho, para ordenar; clicar de novo inverte a ordem.',
  },
  {
    target: 'config-users-view',
    title: 'Obras, Classes ou Acesso final',
    body: 'Troca as colunas da grade: Obras mostra uma coluna por obra; Classes, uma por classe e, nas últimas colunas, os quatro avisos por e-mail; Acesso final, só para leitura, uma por módulo, com o que cada pessoa abre de fato. O número embaixo do nome da coluna diz quantos dos usuários listados têm aquele acesso.',
  },
  {
    target: 'config-users-select',
    title: 'Várias pessoas de uma vez',
    body: 'Marque a caixa ao lado de cada nome; a do cabeçalho marca todos os listados, e Shift+clique marca o intervalo. Aparece uma barra com três campos, Obras, Classes e Avisos: escolha o que for, tudo no mesmo lote se quiser, e clique em Liberar ou Revogar. Os botões dizem quantas pessoas mudam de fato; a revogação nunca tira a única classe de ninguém (quem ficaria sem classe fica como está). A seleção continua ao pesquisar e filtrar, para montar a turma nome a nome.',
  },
  {
    target: 'config-user-role',
    title: 'Papel do usuário',
    body: 'Troca o papel da pessoa assim que você escolhe outro: Consulta, TST, Planejador, Gestor ou Admin. O TST (técnico de segurança do trabalho) lança e finaliza apontamentos na aba 4.1, Segurança do trabalho, e consulta o resto do sistema; o Admin também lança na aba 4.1. Na sua própria linha o campo fica travado: ninguém tira o próprio acesso de administrador.',
  },
  {
    target: 'config-user-works',
    title: 'Obras liberadas',
    body: 'Cada célula cruza uma pessoa com uma obra: preenchida, com o visto, é obra liberada. Clique para liberar ou revogar; quem não tem a obra liberada não a vê na lista de obras. Admin vê todas as obras: as células dele ficam marcadas em cinza, sem clique.',
  },
  {
    target: 'config-user-classes',
    title: 'Classes da pessoa',
    body: 'Na visão Classes, cada célula dá ou tira uma classe da pessoa, na hora; ela abre a soma das classes dela. A última classe de alguém não sai com um clique: dê outra classe antes de retirar esta (para cortar todo o acesso, retire as obras ou exclua o usuário). Admin vê todos os módulos e não precisa de classe: as células dele ficam marcadas em cinza, sem clique. Quem está com o "Acesso anterior" traz, embaixo do nome, a classe sugerida e o que ganharia ou perderia; Aplicar troca o acesso anterior pela sugestão.',
  },
  {
    target: 'config-user-notices',
    title: 'Avisos por e-mail',
    body: 'As últimas colunas da visão Classes não abrem tela: dizem quem recebe, nas obras dele, o e-mail da lista de presença, do embargo do checklist (3ª não conformidade seguida), da divergência de nota do estoque e da empresa sem ligação com o Sienge no Diário de Obra. Ficam por pessoa, fora das classes, e valem também para administradores, que só recebem se marcados.',
  },
  {
    target: 'config-user-final',
    title: 'Acesso final',
    body: 'Só para leitura: os módulos que cada pessoa abre de fato, a soma das classes dela. Passe o mouse na marca para ver de qual classe ela vem; em amarelo, o acesso anterior, de antes das classes; em cinza, o admin, que vê tudo. Sem o módulo, a aba some e o endereço leva ao Dashboard da obra. Para mudar, troque a classe da pessoa ou o que a classe abre.',
  },
  {
    target: 'config-user-delete',
    title: 'Excluir usuário',
    body: 'A lixeira no fim da linha. Depois de confirmar, a pessoa perde o acesso ao Obra 360 e precisa ser cadastrada de novo; a conta de login continua valendo nos outros sistemas da ATR. Não aparece na sua própria linha.',
  },
  {
    target: 'config-suprimentos-insumos',
    title: 'Suprimentos: insumos e lead times',
    body: 'O cadastro único dos insumos do cronograma de suprimentos, por tipo (EQP, MAT, MO). Em cada um, o fluxo interno em dias úteis (perfil Padrão, Crítico ou os dias de cada etapa: EAP, 1ª alçada, Cotação, 2ª alçada e Contrato), os dias do fornecedor depois da assinatura (marque quando o fornecedor confirmou; sem a marca o prazo aparece riscado, a confirmar), a fonte do número e o lead time próprio de uma obra. Grava linha a linha e cada mudança fica no histórico. Edita quem tem o módulo Suprimentos.',
  },
  {
    target: 'config-suprimentos-receita',
    title: 'Insumos por atividade',
    body: 'Os insumos que cada atividade do macrofluxo padrão leva, para todas as obras: é daqui que nasce cada contratação. A exceção de uma obra só (acrescentar ou tirar um insumo ali) se faz na aba Suprimentos do painel do bloco da Linha de Balanço.',
  },
  {
    target: 'config-macrofluxo',
    title: 'Macrofluxo padrão',
    body: 'As atividades padrão da ATR, por etapa da obra, com sigla, nome, ordem e ativa. Cada serviço da Linha de Balanço de cada obra aponta para uma delas; é a ponte entre o cronograma da obra e os insumos.',
  },
  {
    target: 'config-de-para',
    title: 'De-para por obra',
    body: 'Escolha a obra e ligue cada serviço da Linha de Balanço a uma atividade padrão, ou marque "fora do padrão". O sistema sugere pelo nome, mas a sugestão só vale depois de confirmada (uma a uma ou todas de uma vez). A ligação fica no nome do serviço e sobrevive à reimportação do Prevision. A obra entra no cronograma de suprimentos com o primeiro serviço ligado.',
  },
  {
    target: 'config-db',
    title: 'Banco de dados',
    body: 'Pergunta ao banco quais migrações conhecidas já estão aplicadas. Faltando uma crítica, as telas não carregam; faltando uma opcional, só a funcionalidade dela fica indisponível. A tabela diz o que cada uma faz e o efeito da falta.',
  },
  {
    target: 'config-db-refresh',
    title: 'Verificar de novo',
    body: 'Refaz a consulta ao banco. Use depois de aplicar uma migração no painel do Supabase, para conferir se ela entrou.',
  },
  {
    target: 'config-versoes',
    title: 'Versões do sistema',
    body: 'Cada publicação do Obra 360, da mais nova para a mais antiga, com o que mudou. A primeira linha é a versão em uso, a mesma da lateral: se depois de publicar a lateral ainda mostra o número antigo, a publicação não subiu. V A.B.C: A em evolução grande, B em funcionalidade nova, C em correção.',
  },
];
