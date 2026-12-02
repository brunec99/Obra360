import type { TourStep } from '../tours';

export const steps: TourStep[] = [
  {
    title: 'Configurações',
    body: 'Tela restrita a administradores: cadastro de usuários, quem aguarda liberação, papéis, acesso às obras e aos módulos, o estado do banco de dados e o histórico de versões. Quem desenvolve o sistema vê também o takt de cada sequência.',
  },
  {
    target: 'config-ajuda',
    title: 'Como funciona',
    body: 'Abre o resumo das regras desta tela: takt, cadastro e acessos, e a diferença entre migrações críticas e opcionais. Fecha com Esc ou clicando fora.',
  },
  {
    target: 'config-restrito',
    title: 'Acesso restrito',
    body: 'Seu papel não é de administrador, então esta tela não mostra nada. Peça a um administrador para mudar seu papel, suas obras ou seus módulos.',
  },
  {
    target: 'config-takt',
    title: 'Takt por obra',
    body: 'Uma linha por obra, com cada sequência de produção dela: o takt padrão e a data de início do primeiro vagão. Só quem desenvolve o sistema vê esta seção, porque os vagões ainda estão em desenvolvimento.',
  },
  {
    target: 'config-takt-field',
    title: 'Takt padrão',
    body: 'Duração, em dias (de 1 a 365), dos vagões que a sequência gera na regeneração pelo Prevision e na sincronização com o longo prazo. Ao mudar o número aparece Salvar; vagões já criados não mudam.',
  },
  {
    target: 'config-start-date',
    title: 'Início do primeiro vagão',
    body: 'Enquanto nenhum vagão da sequência for liberado, a regeneração pelo Prevision parte desta data em vez de hoje; depois, o limite passa a ser o vagão liberado. Ao mudar a data aparece Salvar; salvar com o campo vazio volta a partir de hoje.',
  },
  {
    target: 'config-requests',
    title: 'Aguardando liberação',
    body: 'Aparece quando há alguém sem obra liberada. Desde 01/12/2026 a entrada é só pelo Portal Inteligência: quem o Portal libera e ainda não tinha cadastro entra sozinho, como consulta e sem obra, e não vê nada até você liberar obras e módulos na grade abaixo. Quem não deve usar o Obra 360 se revoga no Portal.',
  },
  {
    target: 'config-invite',
    title: 'Cadastrar usuário',
    body: 'Para a pessoa já chegar com papel e obras. Informe o e-mail (o nome é opcional) e clique em Cadastrar: ela entra pelo Portal Inteligência com esse e-mail, e nenhum e-mail é enviado. O Obra 360 precisa estar liberado para ela no Portal.',
  },
  {
    target: 'config-invite-role',
    title: 'Papel',
    body: 'Consulta só vê; TST (técnico de segurança do trabalho) lança e finaliza apontamentos na aba 3.1 e consulta o resto; Planejador edita o planejamento; Gestor também cadastra obras, libera vagão em caráter excepcional e reabre vagão terminal; Admin, além disso, usa esta tela e também lança na aba 3.1. Dá para trocar depois, na grade.',
  },
  {
    target: 'config-users',
    title: 'Usuários e acessos',
    body: 'Uma grade com uma linha por pessoa, em ordem alfabética, e uma coluna por obra (ou por módulo). O que se muda aqui vale na hora, sem botão de salvar.',
  },
  {
    target: 'config-users-filters',
    title: 'Pesquisar e filtrar',
    body: 'Pesquise pelo nome ou pelo e-mail (sem diferença de acento) e filtre por papel ou por obra; "Sem obra liberada" mostra quem foi cadastrado e ainda não vê nada. Clique em Usuário ou em Papel, no cabeçalho, para ordenar; clicar de novo inverte a ordem.',
  },
  {
    target: 'config-users-view',
    title: 'Obras ou módulos',
    body: 'Troca as colunas da grade: Obras mostra uma coluna por obra; Módulos, uma por módulo liberado por pessoa, inclusive Curto prazo, Quadro de Restrições, Terminalidade, Vistoria de segurança e Checklist de equipamentos. O número embaixo do nome da coluna diz quantos dos usuários listados têm aquele acesso.',
  },
  {
    target: 'config-users-select',
    title: 'Várias pessoas de uma vez',
    body: 'Marque a caixa ao lado de cada nome; a do cabeçalho marca todos os listados, e Shift+clique marca o intervalo. Aparece uma barra com dois campos, Obras e Módulos: escolha as obras, os módulos ou os dois no mesmo lote e clique em Liberar ou Revogar. Os botões dizem quantas pessoas mudam de fato. A seleção continua ao pesquisar e filtrar, para montar a turma nome a nome.',
  },
  {
    target: 'config-user-role',
    title: 'Papel do usuário',
    body: 'Troca o papel da pessoa assim que você escolhe outro: Consulta, TST, Planejador, Gestor ou Admin. O TST (técnico de segurança do trabalho) lança e finaliza apontamentos na aba 3.1, Segurança do trabalho, e consulta o resto do sistema; o Admin também lança na aba 3.1. Na sua própria linha o campo fica travado: ninguém tira o próprio acesso de administrador.',
  },
  {
    target: 'config-user-works',
    title: 'Obras liberadas',
    body: 'Cada célula cruza uma pessoa com uma obra: preenchida, com o visto, é obra liberada. Clique para liberar ou revogar; quem não tem a obra liberada não a vê na lista de obras. Admin vê todas as obras: as células dele ficam marcadas em cinza, sem clique.',
  },
  {
    target: 'config-user-modules',
    title: 'Módulos liberados',
    body: 'Na visão Módulos, cada célula libera ou bloqueia um módulo para a pessoa: longo prazo, vagões, médio prazo, curto prazo, Quadro de Restrições, terminalidade, vistoria de segurança, checklist de equipamentos e, no Apoio, modelo federado, arquivos IFC, dívidas e integrações. Sem o módulo, a aba some e o endereço leva ao Dashboard da obra. O Dashboard da obra e as configurações da obra são abertos a todos e não aparecem, como diz a nota abaixo da grade. Admin vê todos: as células dele ficam marcadas em cinza, sem clique. A coluna “Concluir apontamentos”, ao lado da segurança, não é uma tela: deixa a pessoa finalizar apontamentos de segurança em aberto, com a foto da correção, sem ser TST. A coluna “Aviso de embargo”, ao lado do checklist, também não é uma tela: marca o engenheiro da obra, que recebe o e-mail quando o mesmo item do checklist sai não conforme 3 vezes seguidas (para o admin ela vale só se marcada).',
  },
  {
    target: 'config-user-delete',
    title: 'Excluir usuário',
    body: 'A lixeira no fim da linha. Depois de confirmar, a pessoa perde o acesso ao Obra 360 e precisa ser cadastrada de novo; a conta de login continua valendo nos outros sistemas da ATR. Não aparece na sua própria linha.',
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
