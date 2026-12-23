/** Versão do Obra 360 (01/12/2026, pedido do usuário, que não conseguia saber se uma publicação tinha
 * subido). O número aparece na lateral, logo abaixo do menu, e o histórico fica em Configurações (só
 * admin). A versão mora no CÓDIGO, e não no banco: entra na imagem junto com todo o resto, então a lateral
 * mostra exatamente o que está rodando. Se a lateral ainda mostra o número antigo, a publicação não subiu.
 *
 * Nomenclatura "V A.B.C", com A, B e C inteiros a partir de 1:
 * - A: evolução significativa, do tipo troca de domínio ou de servidor;
 * - B: funcionalidade nova;
 * - C: só correções e pequenas melhorias.
 * Ao subir um número, os da direita voltam a 1: V3.3.2 → V3.4.1 → V4.1.1.
 *
 * Toda publicação em produção acrescenta uma entrada NO TOPO de `APP_VERSIONS`, no próprio commit que vai
 * ser publicado, e preenche o `commit` da entrada anterior (regra em AGENTS.md). `tests/app-version.test.ts`
 * recusa número fora da regra, data fora de ordem e entrada antiga sem commit. */

/** Qual dos três números subiu: `major` = A, `feature` = B, `fix` = C. */
export type VersionLevel = 'major' | 'feature' | 'fix';

export const VERSION_LEVEL_LABEL: Record<VersionLevel, string> = {
  major: 'Evolução',
  feature: 'Funcionalidade nova',
  fix: 'Correção e melhoria',
};

export interface AppVersion {
  /** "1.3.1", sem o V. */
  version: string;
  /** Dia da publicação, no horário de Brasília (AAAA-MM-DD). */
  date: string;
  level: VersionLevel;
  /** Uma linha, para quem usa. */
  title: string;
  /** O que mudou, em frases curtas. */
  changes: string[];
  /** Commit publicado, 12 caracteres (o que `ssh atr-publicar obra360 ver` mostra). A entrada nova vai sem:
   * o commit só passa a existir depois dela, e é preenchido na publicação seguinte. */
  commit?: string;
}

/** Histórico, da mais nova para a mais antiga. As quatro primeiras publicações pelo roteiro do servidor da ATR
 * (30/11/2026, log do `ssh atr-publicar obra360 ver`) foram numeradas depois, quando a regra nasceu. */
export const APP_VERSIONS: readonly AppVersion[] = [
  {
    version: '2.4.1',
    date: '2026-12-23',
    level: 'feature',
    title: 'Sistema mais rápido e campo mais seguro: menos espera para abrir, digitar, salvar e lançar',
    changes: [
      'As telas abrem mais rápido: Diário, Estoque, Segurança, Terminalidade, Checklist e as demais telas que não usam o cronograma deixam de esperar o planejamento inteiro carregar.',
      'Médio prazo: digitar numa célula responde na hora mesmo em cronograma grande, e salvar não recarrega mais a tela inteira.',
      'Curto prazo: a grade responde mais rápido; a semana escolhida fica no endereço (dá para recarregar ou mandar o link); "Levar N" leva várias linhas marcadas para a semana seguinte de uma vez; "Limpar" limpa na hora e o aviso traz "Desfazer".',
      'Segurança e Terminalidade em campo: o formulário abre com o que você usou por último na obra, "Lançar e abrir outro" lança vários em seguida, o botão "Galeria" escolhe fotos que já estão no celular e, com sinal fraco, a tela abre em 3 segundos com o que está guardado. No Android, segurar o dedo no ícone instalado leva direto a Segurança, Terminalidade ou Diário.',
      'Segurança e Terminalidade no computador: as fotos sobem até três de cada vez, "Tentar de novo" envia só as que faltaram e cada gravação responde mais rápido. Na Segurança, se outra pessoa grava antes, a janela fica aberta com o seu texto e "Copiar a descrição".',
      'Diário de Obra: a foto sobe assim que é tirada (a descrição pode vir depois), a foto nova já vem com o local da anterior e "Aplicar este local às fotos sem local" preenche as demais. Se outra pessoa grava o mesmo diário antes, "Trazer de volta o que escrevi" recoloca as suas alterações.',
      'Estoque: a lista que você está bipando fica guardada no aparelho e volta sozinha se a página fechar ("Lote recuperado"), sem lançar o mesmo lote duas vezes. A posição continua vindo sempre do Sienge: a tela abre com a última leitura e a hora dela enquanto atualiza. A saída aparece em Movimentações em até 60 minutos.',
      'Lista de presença: as marcações ficam guardadas no aparelho até a gravação terminar e a lista de hoje abre no turno da hora (Manhã ou Tarde).',
      'Checklist pelo QR: as respostas ficam guardadas no aparelho até o envio ser confirmado, e enviar de novo com sinal ruim grava uma inspeção só.',
      'No Estoque e na Lista de presença, quando a sessão expira no meio de um lançamento, "Entrar de novo" abre o login em outra aba e o que você estava fazendo continua onde estava.',
    ],
  },
  {
    version: '2.3.1',
    date: '2026-12-22',
    level: 'feature',
    title: 'Menu do botão direito: o clique direito abre os comandos do Obra 360 em toda tela',
    changes: [
      'No computador, o botão direito abre o menu do sistema no lugar do menu do navegador. Em cima de um item abre os comandos dele; num espaço vazio, o menu geral: Voltar, Atualizar, Copiar o link, Abrir em nova aba, PDF da tela, Modo reunião, Perguntar à Claudia e Como usar.',
      'Médio prazo (1.2): na linha, na barra e no marco do Gantt, os comandos da tarefa com o atalho de cada um (Informações, Copiar, Colar, Inserir, Recuar, Vincular, Criar pendência, Levar para o curto prazo, Excluir…). Com várias linhas marcadas, o menu vale para todas.',
      'Linha de Balanço (1.1): no bloco, Informações, Predecessoras, Lançar medição, Editar o pacote, Marcar, Criar pendência e Excluir; num ponto vazio, Nova tarefa aqui com o local e o dia.',
      'Curto prazo (1.3): na linha da semana, Apontar Sim ou Não, Limpar, Levar para a semana seguinte, Inserir, Subir e Descer, Marcar e Excluir; com várias marcadas, Apontar nas N.',
      'Quadro de Restrições (1.4): no card, Abrir, Mover para, Trocar o responsável, Etiqueta, Copiar o link do card e Excluir; na coluna, Nova pendência.',
      'Só aparece o que a pessoa pode fazer: quem só consulta, o cadeado fechado e a semana encerrada tiram os itens que editam. Nenhum botão saiu das barras.',
      'Campos de texto, texto selecionado, links e fotos continuam com o menu do navegador, e Shift + botão direito o abre em qualquer ponto. No celular nada muda.',
    ],
    commit: '4100d46dd6bd',
  },
  {
    version: '2.2.1',
    date: '2026-12-22',
    level: 'feature',
    title: 'Classes de usuário em Configurações: o acesso aos módulos passa a vir da classe da pessoa',
    changes: [
      'Novo quadro “Classes de usuário” em Configurações (só admin): cada coluna é uma classe e cada linha, um módulo do menu. O administrador marca o que a classe acessa e confirma em “Salvar alterações”; antes de salvar, a barra diz quem ganha e quem perde cada módulo. Vale na hora para todos da classe.',
      'Cada classe se renomeia, ganha descrição, se duplica e se exclui (só quando ninguém a tem). “+ Nova classe” cria outra. Vêm 8 classes prontas, tiradas das liberações de hoje: Engenharia da obra, Coordenação de obras, Planejamento corporativo, Suprimentos, Administrativo de obra, Segurança do trabalho, Diretoria e Concluir apontamentos (complementar).',
      'Na grade de usuários, a visão “Módulos” dá lugar a “Classes”, para dar ou tirar a classe de cada pessoa, e a “Acesso final”, só para conferir o que cada um abre e de qual classe veio. Quem tem duas classes recebe a soma. A última classe de alguém não sai com um clique: dê outra antes.',
      'Os quatro avisos por e-mail (lista de presença, embargo, divergência de nota e empresa sem ligação com o Sienge) continuam por pessoa, nas últimas colunas da visão Classes. Papel e obras também continuam por pessoa, e o administrador segue vendo tudo sem classe.',
      'A barra de seleção em lote leva obras, classes e avisos. O “Cadastrar usuário” pede o papel e ao menos uma classe.',
      'Ninguém ganha nem perde acesso na troca: quem já batia com uma classe saiu com ela; os demais ficam com o “acesso anterior” até o administrador aplicar a classe sugerida na própria grade.',
    ],
    commit: '55399578b06d',
  },
  {
    version: '2.1.5',
    date: '2026-12-22',
    level: 'fix',
    title: 'IDP só com os blocos da linha de base; datas da linha de base na tarefa',
    changes: [
      'O bloco que não está na linha de base fica fora do IDP: não entra no real nem no planejado. O cartão do IDP diz quantos ficaram fora e quanto pesam. O avanço físico da obra continua com eles.',
      'Blentt passou de 0,78 para 0,77 e Mozine de 0,80 para 0,79; Atmos, Brizz, Essenza e Tauá não mudaram.',
      'Ao abrir uma tarefa do longo prazo, o início e o término da linha de base aparecem logo abaixo do título, em qualquer aba.',
      'Ao passar o mouse sobre um bloco, a dica mostra as datas da linha de base e o desvio mesmo sem linha de base escolhida no seletor.',
    ],
    commit: 'dd1000779dcf',
  },
  {
    version: '2.1.4',
    date: '2026-12-22',
    level: 'fix',
    title: 'IDP do longo prazo: sempre contra a linha de base e pesado pelo orçamento',
    changes: [
      'O IDP é o % físico real dividido pelo % físico planejado pela linha de base. Obra sem linha de base salva não mostra IDP: o planejado não sai mais do cronograma atual.',
      'O peso de cada serviço é o valor orçado dele. Antes, bastava um pacote sem custo para a obra inteira voltar a pesar pela duração; agora a duração só vale para a obra sem orçamento. Pacote sem orçamento próprio pesa só a parte dele no custo indireto.',
      'Atmos, Blentt, Brizz, Essenza, Mozine e Tauá não mudam de número: já tinham orçamento em todos os pacotes e linha de base.',
    ],
    commit: '49422fe1b2d8',
  },
  {
    version: '2.1.3',
    date: '2026-12-21',
    level: 'fix',
    title: 'Ícone do sistema: a logo da ATR no lugar da Takt',
    changes: [
      'O ícone da aba do navegador passa a ser o símbolo da logo da ATR, as três pétalas azuis.',
      'O atalho na tela inicial do celular e no Dock do Mac também mostra a logo da ATR, sobre fundo branco. Quem já tinha o atalho precisa apagá-lo e adicionar de novo para ver o ícone novo.',
    ],
    commit: '63c4a5469da9',
  },
  {
    version: '2.1.2',
    date: '2026-12-21',
    level: 'fix',
    title: 'Configurações: sai o bloco "Takt por obra"',
    changes: [
      'O bloco "Takt por obra" saiu da tela Configurações, com o takt padrão e o início do primeiro vagão de cada sequência. Os valores já gravados não mudam.',
    ],
    commit: 'e7ee2cb2ac76',
  },
  {
    version: '2.1.1',
    date: '2026-12-20',
    level: 'major',
    title: 'Controle de custos (2.1): o módulo de custo da obra, agora com o saldo do comprometido',
    changes: [
      'O Obra 360 passa para a versão 2 com o Controle de custos (aba 2.1): orçado, realizado, comprometido e tendência de cada pacote da Linha de Balanço e de cada linha do orçamento do Sienge, com leitura toda segunda-feira e resumo por e-mail.',
      'Coluna nova “Saldo do comprometido”: o comprometido menos o realizado até hoje. Quando dá zero ou menos, aparece um traço. Cada linha faz a conta com os próprios números.',
      'O saldo do comprometido está nas duas visões (por pacote e por linha do orçamento), nos itens de cada pacote, nos blocos de indiretos, fora dos pacotes e sem pacote, no cartão do comprometido e no PDF.',
      'O saldo do comprometido também aparece nos dashboards, no e-mail semanal de custos e nas respostas da Claudia.',
    ],
    commit: 'eeb9d6b94840',
  },
  {
    version: '1.41.1',
    date: '2026-12-20',
    level: 'feature',
    title: 'Diário de Obra: responsáveis por obra, com lembrete por e-mail às 10h e às 15h',
    changes: [
      'Nova seção “Responsáveis pelo Diário de Obra” em Configurações da obra: um botão marca quem é responsável. Pode haver mais de um, e só se marca quem pode enviar o diário (tem o Diário de Obra liberado e não é Consulta).',
      'Quem é responsável recebe um e-mail às 10h e outro às 15h, nos dias de trabalho da obra (pelo calendário da obra, sem os feriados nacionais), dizendo se o diário de hoje já foi enviado ao Sienge: enviado, rascunho salvo, recusado pelo Sienge ou não começado. Embaixo vêm os dias dos últimos 7 que ficaram sem envio, com o link de cada um.',
      'Um e-mail só por horário, com todas as obras da pessoa, e o assunto já diz o resultado. Obra sem ligação com o Sienge não tem lembrete.',
      'O alto do Diário de Obra mostra quem são os responsáveis, ou avisa que ninguém recebe o lembrete. Os dashboards e os PDFs mostram os responsáveis de cada obra, e a Claudia responde quem é responsável e se o diário de hoje saiu.',
    ],
    commit: '3abf2cf30f96',
  },
  {
    version: '1.40.1',
    commit: '02e25eb178c2',
    date: '2026-12-19',
    level: 'feature',
    title: 'Controle de custos (2.1): visão por linha do orçamento, com % físico, % financeiro e tendência por linha',
    changes: [
      'Novo botão “Por pacote | Por linha do orçamento” acima da tabela da 2.1. A visão por orçamento mostra a EAP do Sienge (unidade construtiva, grupos e itens) com orçado, realizado, comprometido e saldo. Cartões, avisos e “Semana a semana” continuam iguais, e a tela abre na última visão usada.',
      'Cada linha traz o % físico executado (pela medição dos pacotes ligados a ela; nos indiretos, o avanço da obra), o % financeiro realizado (realizado até o corte ÷ orçado), a diferença entre os dois em pontos e a tendência de custo da própria linha.',
      'A etiqueta “acima do orçado” marca a linha cujo realizado + comprometido passa do orçado com 5% de folga. Há busca por código ou descrição, “Abrir até” um nível e os filtros “Só com lançamento” e “Só acima do orçado”. O clique no item mostra os documentos do Sienge e o pacote da Linha de Balanço.',
      'O PDF imprime a visão aberta: na visão por orçamento, as unidades, o primeiro nível e os itens acima do orçado. A Claudia responde por linha do orçamento, e os dashboards e o e-mail de segunda mostram quantos itens passaram do orçado.',
      'Os nomes dos grupos da EAP passam a vir em cada leitura do Sienge.',
    ],
  },
  {
    version: '1.39.1',
    commit: 'f73d029f95d5',
    date: '2026-12-19',
    level: 'feature',
    title: 'Controle de custos (2.1): orçado, realizado e tendência por pacote, a partir do Sienge',
    changes: [
      'Novo grupo “2 · Custo” no menu da obra, com a tela 2.1 Controle de custos. Cada pacote da Linha de Balanço mostra o orçado atual do Sienge, o realizado, o comprometido, o quanto foi medido e a tendência de custo final. Primeira obra: Tauá.',
      'A tendência segue a medição: com 10% ou mais medido, realizado ÷ medido; com menos, o maior entre orçado e realizado + comprometido; pacote concluído, realizado + comprometido. O corte é a última medição fechada da Linha de Balanço, e “Realizado até hoje” mostra o que entrou depois.',
      'Os custos indiretos (os que se repartem por dez pacotes ou mais) ficam num bloco próprio, com o gasto mês a mês e a tendência pelo tempo que falta. O que tem lançamento fora dos pacotes e o que não tem ligação com o orçamento aparecem em separado.',
      'Avisos por pacote: saldo contratado maior que o que falta, contratado acima do orçado e gasto sem medição. Um clique no pacote abre os itens do orçamento e os documentos do Sienge.',
      'Toda segunda-feira às 7h o Sienge é lido, a foto da semana fica guardada (“Semana a semana”) e sai um e-mail aos administradores e a quem tem a 2.1 da obra. “Atualizar do Sienge” lê de novo na hora, até uma vez por hora. Tem PDF e tour.',
      'A tela 2.1 é liberada por pessoa, como o Estoque. Os números de custo aparecem também no Dashboard da obra e no PDF dele, no Dashboard geral, no resumo de sábado e na Claudia, só para quem tem a 2.1.',
      'Menu renumerado: Controles de obra passa a 3 (3.1 Terminalidade a 3.6 FVS) e SST passa a 4 (4.1 Segurança do trabalho e 4.2 Checklist de equipamentos). As telas e as liberações não mudaram, só o número.',
    ],
  },
  {
    version: '1.38.1',
    commit: 'b81495196228',
    date: '2026-12-17',
    level: 'feature',
    title: 'Linha de Balanço: desfazer tudo, lançar depois de um serviço, tipos de ligação, marcos e cenários',
    changes: [
      '“Desfazer” (Ctrl+Z) e “Refazer” (Ctrl+Shift+Z ou Ctrl+Y) passam a voltar tudo na Linha de Balanço, não só datas: lançamento e atualização pelo fluxo, nova tarefa, exclusão de blocos, ligações, remover folgas, editar e mover o pacote, restaurar linha de base e mudança de calendário. Até 50 passos; o passo que não pode voltar (bloco já medido, algo que outra pessoa mudou) diz por quê.',
      '“Lançar fluxo” pode começar depois de um serviço da obra, no mesmo local ou até 3 abaixo ou acima, com espera, tipo de ligação e “Não antes de” opcional, com a prévia local a local.',
      'As ligações ganham os tipos do Project: término → início (TI), início → início (II), término → término (TT) e início → término (IT), com a espera, na janela da tarefa, no “Editar o pacote”, nos fluxos e na “Nova tarefa”. As ligações de hoje continuam TI, sem mudar nenhuma data.',
      'Marcos: “Nova tarefa” › Marco cria um evento sem duração num local (losango) ou na obra inteira (linha tracejada), com prazo opcional. Marco que passa do prazo fica vermelho e entra em “Atrasos”; na medição é cumprido ou não. O marco não pesa no avanço nem no IDP, e aparece em “Próximos marcos” no Dashboard geral, na aba 0, nos PDFs e no resumo de sábado.',
      'Cenários: o seletor “Cronograma” abre uma cópia do oficial para testar outra sequência sem mexer nele. A barra compara o término e os marcos com o oficial, o gráfico mostra o oficial tracejado, e “Adotar como oficial” leva tudo ao oficial numa gravação só, com uma linha de base automática antes. Medição, custos, locais e linhas de base ficam só no oficial.',
      'Linha de base de referência: uma linha de base por obra fica com o cadeado “Referência dos indicadores”, e é com ela que IDP, Curva S, dashboards, PDF, Claudia e o resumo de sábado comparam. Troca-se por “Tornar referência”, e ela não pode ser excluída. Cada obra começou com a referência que o IDP já usava, então nenhum número mudou.',
    ],
  },
  {
    version: '1.37.3',
    commit: 'cb94c7c62c8b',
    date: '2026-12-16',
    level: 'fix',
    title: 'Checklist de equipamentos: a assinatura é do responsável pelo preenchimento',
    changes: [
      'No formulário do checklist (tela do sistema), os campos “Operador do equipamento”, “Empresa do operador” e “Assinatura do operador” passaram a se chamar “Responsável pelo preenchimento”, “Empresa do responsável pelo preenchimento” e “Assinatura do responsável pelo preenchimento”. Continuam opcionais.',
      '“Ver respostas” e o relatório em PDF mostram o nome como “Responsável pelo preenchimento”. O que já foi gravado não muda, e a tela do QR segue igual.',
    ],
  },
  {
    version: '1.37.2',
    commit: 'a97ad88b188a',
    date: '2026-12-16',
    level: 'fix',
    title: 'E-mails do sistema pela caixa aplicativo@ da ATR',
    changes: [
      'Os e-mails automáticos do Obra 360 (menção na lista de pendência, checklist com não conformidade ou embargo, lista de presença, apontamento de segurança reaberto, divergência na entrada de nota, empresa sem ligação com o Sienge e o resumo de sábado) agora saem de “ATR · Obra 360 (não responda)”, pela caixa aplicativo@atrincorporadora.com.br, e não mais pelo nao-responda@taktengenharia.com.br.',
      'O texto de cada e-mail é o mesmo. Embaixo vem também o rodapé da ATR. O envio leva até um minuto e, se falhar, o sistema tenta de novo sozinho.',
    ],
  },
  {
    version: '1.37.1',
    commit: 'de4e15f5b9d6',
    date: '2026-12-15',
    level: 'feature',
    title: 'Cronograma de suprimentos: as compras saem da Linha de Balanço',
    changes: [
      'Dashboard geral: a aba Compras virou Suprimentos. Cada insumo aparece num cronograma com as obras, as etapas da contratação (EAP, alçadas, cotação, contrato), o prazo do fornecedor e a data em que a obra precisa dele. Há também a visão em lista.',
      'A data vem sozinha: cada atividade do macrofluxo padrão leva os seus insumos (estrutura: aço, concreto, madeirite…), cada insumo tem o seu lead time, e a Linha de Balanço de cada obra dá a necessidade. Se o cronograma da obra muda, as datas mudam.',
      'Em cada contratação dá para registrar a etapa, o responsável e a próxima ação. O selo “cotar junto” mostra o mesmo insumo em obras que começam a contratar com até 60 dias de diferença.',
      'Configurações: novas seções Suprimentos (insumos, lead times e insumos por atividade) e Macrofluxo padrão (as atividades padrão e o de-para dos serviços de cada obra).',
      'Linha de Balanço: aviso com as atividades do macrofluxo padrão que faltam na obra (no Bioma: equipamentos, prumadas, pintura final, acabamentos elétricos, limpeza grossa, retoques, paisagismo…) e, no painel do bloco, os insumos do serviço.',
      'Quadro de Restrições: o card não tem mais o campo “Pacote de compra”; o quadro volta a ser só da obra. A etiqueta EQP continua.',
    ],
  },
  {
    version: '1.36.2',
    commit: '913435ecdac6',
    date: '2026-12-15',
    level: 'fix',
    title: 'Diário de Obra: o aviso de empresa sem ligação com o Sienge não some mais sozinho',
    changes: [
      'O número no item 2.4 e a lista do aviso sumiam minutos depois de aparecer: o servidor de testes, sem o Sienge, apagava o que a produção tinha conferido. Agora só a produção mexe na lista, e o e-mail do dia sai só dela.',
    ],
  },
  {
    version: '1.36.1',
    commit: '1063f4853e17',
    date: '2026-12-15',
    level: 'feature',
    title: 'Custos: custo indireto em partes iguais e rateio de um item entre pacotes',
    changes: [
      'Longo prazo, visão Custos (1.1): os itens sem pacote (não apropriados) são o custo indireto e entram no peso do avanço físico e do IDP em partes iguais entre os pacotes com blocos, como no Agilean. Antes ficavam de fora.',
      'O cartão “Custo indireto · não apropriado” fica sempre à vista, com o total e quanto cada pacote recebe; na tabela, cada pacote mostra a parte dele (“+ R$ … indireto”).',
      '“Ratear”: um item do orçamento (ou vários marcados) se reparte entre os pacotes escolhidos, em partes iguais, pela duração dos blocos ou pelo custo que cada pacote já tem, com prévia. O filtro pelo nome marca, por exemplo, todos os pacotes de fachada de uma vez.',
    ],
  },
  {
    version: '1.35.1',
    commit: '7bf328f81952',
    date: '2026-12-15',
    level: 'feature',
    title: 'Diário de Obra: empresa sem ligação com o Sienge (sugestão, coringa e aviso)',
    changes: [
      'Ligações com o Sienge (2.4): cada empresa sem ligação mostra os tipos de equipe parecidos, com o motivo, e o botão “Confirmar”. Nada é ligado sem o clique.',
      'Coringa: o administrador escolhe um tipo de equipe para receber, em último caso, a empresa sem ligação. Quem foi no coringa aparece nas observações do diário.',
      'Conferência do envio: cada empresa diz se vai no coringa ou se não segue, e a hora das listas da manhã e da tarde. Com alguém de fora, o envio pede “Enviar mesmo assim”.',
      'Aviso ao administrador: número no item 2.4 do menu, aviso no topo do Diário com “Ligar agora” e e-mail diário a quem tem a permissão.',
      'Diário enviado: avisa quando a lista de presença mudou depois do envio, com quantas pessoas a mais ou a menos.',
      'Dashboards (aba 0, geral, PDFs e Claudia): quanto do efetivo da lista foi ao Sienge, no coringa e de fora, nos diários enviados desde 14/12.',
    ],
  },
  {
    version: '1.34.1',
    commit: '27a489abdedb',
    date: '2026-12-14',
    level: 'feature',
    title: 'Diário de Obra: copiar os equipamentos do dia anterior',
    changes: [
      'Equipamentos (2.4): o botão “Copiar anterior” repete os equipamentos do último diário da obra, com a quantidade e a situação (em uso, parado ou quebrado). O que o dia já tem não se repete.',
      'Clima e jornada: o diário novo já vem com o horário do último diário da obra em cada turno. Quem entra às 7h lança 07:00 uma vez e os próximos dias vêm assim.',
      'Fotos: ao escolher o local, a foto já vem marcada para o Relatório Fotográfico; desmarque só a que não deve ir.',
    ],
  },
  {
    version: '1.33.4',
    commit: 'e7e36c0af356',
    date: '2026-12-12',
    level: 'fix',
    title: 'Histograma: Empresa e Função em lista suspensa',
    changes: [
      'Lista de presença (2.2): a Função de cada pessoa na lista do turno abre como lista suspensa, com as funções da obra e do portal em ordem alfabética. Escolher na lista grava na hora; a função que não está lá continua podendo ser digitada.',
      'No Avulso, Empresa e Função também abrem como lista suspensa (a empresa traz o cadastro de empreiteiros da obra, as do portal e as da lista). Digitar filtra a lista, e o nome novo entra por “Usar … como empresa nova” ou “função nova”.',
    ],
  },
  {
    version: '1.33.3',
    commit: 'aa4cffa3ce4d',
    date: '2026-12-12',
    level: 'fix',
    title: 'PPC sem a ATR ENG (equipes de escritório)',
    changes: [
      'As linhas da ATR ENG continuam na planilha do curto prazo e nos PDFs, com Status e causa, mas não entram mais em nenhum PPC: o da planilha, o do Fechamento e do painel do PDF, o ranking das obras, a lista de obras, a aba 0, o Dashboard geral, o resumo e o relatório semanal por e-mail e as respostas da Claudia.',
      'As causas, o Pareto e o PPC por empreiteiro também deixam a ATR ENG de fora, e uma linha dela sem Status não deixa mais a semana “em aberto”.',
      'Quando a semana tem linha da ATR ENG, o PPC do cabeçalho da planilha mostra “(sem ATR ENG)”. “ATR” sozinho (a mão de obra própria no campo) continua contando.',
    ],
  },
  {
    version: '1.33.2',
    commit: '360685429dca',
    date: '2026-12-12',
    level: 'fix',
    title: 'Produtividade: Serviço e Empreiteiro em lista suspensa',
    changes: [
      'Folha do dia (2.3): o campo Serviço abre como lista suspensa, com os serviços já lançados na obra em ordem alfabética e a unidade de cada um. Digitar filtra a lista; se o serviço não estiver nela, é só digitar o nome e usar como serviço novo.',
      'O campo Empreiteiro funciona igual, e a lista traz também os empreiteiros do cadastro “Empreiteiros e equipes” da obra, mesmo antes do primeiro lançamento.',
    ],
  },
  {
    version: '1.33.1',
    commit: '1c92acd38ab0',
    date: '2026-12-12',
    level: 'feature',
    title: 'Linha de Balanço: IDP sobre o previsto ao lado do IDP da linha de base',
    changes: [
      'Cartão do IDP (aba 1.1): embaixo da conta, o “IDP sobre o previsto”, que divide o mesmo real pelo previsto do cronograma atual, na mesma data e no mesmo peso. O IDP principal continua sendo o da linha de base: é ele que dá a cor, as faixas e o “pior IDP”.',
      'O IDP sobre o previsto aparece também no quadro “IDP por medição”, na visão Custos, no PDF da medição, na impressão da Linha de Balanço, na aba 0, no Dashboard geral, no resumo semanal e nas respostas da Claudia. Sem linha de base manual ele não aparece, porque os dois números seriam iguais.',
      'Brizz, Atmos e Tauá: o IDP passou a usar a linha de base ativa do Prevision, “Prevision — linha de base ativa (12/12/2026)”. A linha de base das cargas era uma cópia do cronograma do dia. Brizz foi de 1,02 para 0,96, o mesmo número do Prevision. Atmos foi de 0,96 para 0,92 e Tauá de 1,37 para 1,61.',
    ],
  },
  {
    version: '1.32.1',
    commit: '3d45cb5f9ae1',
    date: '2026-12-12',
    level: 'feature',
    title: 'Médio prazo: coluna Local, com filtro e impressão por local',
    changes: [
      'Cronograma do mês (1.2): coluna “Local”, logo depois do nome, com a lista “Locais da obra” (a mesma da Linha de Balanço e do curto prazo, cadastrada em Configurações da obra). Proposta do Daniel.',
      'O resumo também recebe local, e a tarefa sem local próprio herda o do resumo acima dela (aparece em cinza): um local no “4º PAVIMENTO” vale para todas as tarefas do pavimento.',
      'Filtro “Todos os locais / Sem local / cada local” na barra, e a impressão sai com o filtro e com a coluna Local.',
      'O local também está nas Informações da tarefa, vai junto no “Levar para o curto prazo” e aparece nas respostas da Claudia sobre as tarefas do mês.',
    ],
  },
  {
    version: '1.31.1',
    commit: 'e34a2a57231c',
    date: '2026-12-11',
    level: 'feature',
    title: 'Estoque: aviso de insumo que não entrou no estoque e excluir o lançamento de uma nota',
    changes: [
      'Entrada de nota (2.5): depois de lançar, o Obra 360 confere no Sienge o que de fato entrou no estoque. O insumo que o Sienge deixou fora aparece como “Não entrou”, com a quantidade baixada do pedido, e um aviso explica que isso é regra do cadastro do insumo no Sienge.',
      'Visão “Entradas”: “Excluir lançamento”. Primeiro exclua a nota de compra no Sienge, porque a API dele não exclui. Depois confirme aqui com o motivo: o Obra 360 confere que a nota sumiu, marca a entrada como “Excluída” e libera a chave da NF-e para nova entrada.',
      'A situação “Excluída” e as lançadas com insumo fora do estoque aparecem também no Dashboard geral, na aba 0, no resumo semanal e nas respostas da Claudia.',
    ],
  },
  {
    version: '1.30.1',
    commit: '30f2a27d3750',
    date: '2026-12-11',
    level: 'feature',
    title: 'Empreiteiros ligados ao cadastro único do Hub e NCs da FVS por empreiteiro',
    changes: [
      'Configurações da obra, Empreiteiros e equipes: cada empresa pode ser ligada ao empreiteiro do cadastro único do Hub (o mesmo da FVS e do portal do SST, com CNPJ). Sugestões pelo nome com um clique, janela “Ligar ao portal…” com busca por nome ou CNPJ e “Cadastrar na obra” para quem está no portal desta obra e ainda não está no cadastro.',
      'Cronograma de curto prazo (1.3), painel “NCs da FVS”: as NCs se agrupam pelo empreiteiro que corrige, com os selos “pelo portal”, “pelo nome” e “fora do cadastro”, a razão social e o CNPJ. A NC em correção também entra e conta como aberta. A NC sem empreiteiro mostra quem responde por ela (ATR ou o nome digitado na FVS). O filtro Ficha / Apontamento passa a funcionar.',
      'As NCs da FVS levadas para a semana aparecem no PDF da planilha, no quadro do curto prazo da aba 0, no Dashboard geral, no fechamento da semana, no e-mail de sábado e nas respostas da Claudia (“programada na semana N”).',
      'Lista de presença: o funcionário do portal cai na empresa ligada ao Hub antes de se tentar o nome.',
    ],
  },
  {
    version: '1.29.1',
    commit: '3374b9df9737',
    date: '2026-12-10',
    level: 'feature',
    title: 'Medições: relatório da medição em PDF, com avanço, IDP, serviços e fotos',
    changes: [
      'Cronograma de longo prazo (1.1), visão Medições: botão “Gerar PDF”, ao lado de “Exportar CSV”, gera o relatório da medição selecionada em A4, como o do Prevision. Na janela de impressão, escolha “Salvar como PDF”.',
      'O relatório traz o avanço físico acumulado e o avanço nesta medição, o previsto até a data com o desvio, o IDP da medição na cor da faixa, o gráfico e a tabela da evolução medição a medição, os serviços da medição agrupados por local (previsto, anterior, realizado, avanço, desvio, datas reais e observações) e as fotos de cada bloco com legenda.',
      'Os números são os mesmos do quadro “IDP por medição”: linha de base manual mais recente e o peso da obra (custo ou duração). Medição em aberto sai marcada como rascunho.',
    ],
  },
  {
    version: '1.28.3',
    commit: 'ff892406b294',
    date: '2026-12-10',
    level: 'fix',
    title: 'Médio prazo: “Definir linha de base” e o salvamento automático gravam muito mais rápido',
    changes: [
      'A linha de base, o salvamento automático e a exclusão do cronograma passam a ler só o cronograma que está sendo gravado. Antes cada gravação lia o planejamento inteiro das obras, inclusive todo o curto prazo (15,8 MB para quem é administrador), e a linha de base demorava e podia não sair.',
    ],
  },
  {
    version: '1.28.2',
    commit: '2932315d26c8',
    date: '2026-12-10',
    level: 'fix',
    title: 'Linha de Balanço: o cadeado “Datas travadas” vale também na janela da tarefa',
    changes: [
      'Com o cadeado do gráfico fechado, a janela “Informações da tarefa” mostra início, duração, término e predecessoras só para ver, com o aviso “Datas travadas” e o botão “Liberar datas”, que abre o cadeado ali mesmo. Datas reais, anotações, equipe e unidade continuam editáveis.',
    ],
  },
  {
    version: '1.28.1',
    commit: '6a9dc78d120c',
    date: '2026-12-10',
    level: 'feature',
    title: 'Longo prazo: clicar no bloco abre as informações da tarefa; Quadro de Restrições na altura da tela',
    changes: [
      'Linha de Balanço (1.1): um clique num bloco, no gráfico ou na Tabela, abre a janela “Informações da tarefa”, como no médio prazo. Abas Geral (início, duração e término; mudar o término refaz a duração em dias úteis), Predecessoras (a espera de cada uma, retirar e acrescentar, e as sucessoras), Medição (situação, datas reais e fotos), Restrições e Anotações. O OK grava tudo de uma vez e um Ctrl+Z desfaz datas e ligações juntas.',
      'Linha de Balanço: acima do gráfico fica só um resumo do bloco selecionado, com o botão para reabrir a janela.',
      'Quadro de Restrições (1.4): rolando a página até o quadro, as colunas vão até o pé da tela e cada uma rola os próprios cards, como no Pipefy. Saiu também a área em branco que aparecia embaixo do quadro nas obras com colunas longas.',
    ],
  },
  {
    version: '1.27.3',
    commit: '579ead5e7670',
    date: '2026-12-10',
    level: 'fix',
    title: 'Tela grande: o conteúdo ocupa a largura inteira da janela',
    changes: [
      'Em monitor grande ou na TV, as telas paravam em 1.600 px de largura e sobrava uma faixa branca dos dois lados. Agora toda tela vai de borda a borda: cronogramas, tabelas, gráficos e dashboards usam a janela inteira. Antes só o curto prazo fazia isso.',
      'Estoque (2.5): a leitura dos códigos e a entrada de nota também deixaram de ter largura máxima.',
    ],
  },
  {
    version: '1.27.2',
    commit: '4ab9928380dd',
    date: '2026-12-09',
    level: 'fix',
    title: 'Linha de Balanço: IDP do Essenza contra a linha de base ativa do Prevision',
    changes: [
      'Essenza, aba 1: o IDP saía 1,00 porque a linha de base gravada na carga de 23/11 era o próprio cronograma do Prevision daquele dia. Entrou a linha de base “Prevision — linha de base ativa (09/12/2026)”, com as datas da linha de base ativa do Prevision em 540 dos 545 blocos, e o IDP passou a 0,82 na medição 1 (23/11). O Prevision mostra 0,80 em 04/12: lá o realizado é o de 04/12 e o peso é o custo de cada atividade; aqui é o custo do pacote repartido pela duração.',
      'A carga de uma obra pela API do Prevision passa a gravar a linha de base ativa dele (lida pela API REST, a da tela Integrações), e não mais as datas do dia da carga. Atmos, Brizz e Tauá continuam com a linha de base da carga; o mesmo acerto está pronto para elas, a pedido.',
    ],
  },
  {
    version: '1.27.1',
    commit: '6eb4a53b4d9f',
    date: '2026-12-09',
    level: 'feature',
    title: 'Estoque: a entrada de nota converte a unidade de movimento do Sienge',
    changes: [
      'Entrada de nota (2.5): cada linha ganhou a coluna “Un. de movimento”, como no Sienge, com as unidades cadastradas no insumo e o fator de cada uma (“un · 1 un = 5 l”). A unidade já vem escolhida pelo preço, pelo nome da unidade da nota ou pela do pedido, e a tela diz de onde veio; dá para trocar.',
      'A quantidade e o custo da nota são convertidos para a unidade do pedido antes do confronto: 5 galões de desinfetante viram 25 litros, e é essa quantidade que vai ao Sienge. Unidade diferente deixa de travar sozinha; se a unidade do pedido não tiver fator no cadastro do insumo, a linha trava pedindo o cadastro ao Suprimentos.',
      'O painel segue o desenho do Sienge: a nota à esquerda e a entrega do pedido à direita, na mesma linha, com a situação na ponta e, embaixo, as entregas que a nota não atende. No celular, cada linha vira um cartão.',
      'A ligação automática entre a nota e o pedido ficou melhor: usa o preço convertido e aceita descrições como “DESINFETANTE 05L LAVANDA” para “Desinfetante”.',
    ],
  },
  {
    version: '1.26.1',
    date: '2026-12-09',
    level: 'feature',
    title: 'Segurança do trabalho: reabrir pede justificativa e avisa os TSTs por e-mail; risco de morte na aba 0',
    changes: [
      'Segurança do trabalho (3.1): “Reabrir” um apontamento finalizado agora pede a justificativa da reabertura, obrigatória, no computador e no modo de campo. Ela fica gravada no apontamento com a data, a hora, quem reabriu e quantas vezes ele já voltou, e aparece na janela do apontamento, na lista, no cartão do celular e no PDF.',
      'Os TSTs da obra recebem um e-mail com a justificativa, o risco, quando o apontamento tinha sido finalizado e por quem, e o botão “Abrir o apontamento”, que abre a aba 3.1 já no apontamento. Quem reabriu não recebe.',
      'Dashboard da obra (aba 0), quadro 3.1: dois cartões novos de risco de morte, “Risco de morte em aberto” no fim do período e “Risco de morte: dias para resolver” (média dos finalizados no período). Saem também no PDF.',
    ],
    commit: 'e1bfd629c48f',
  },
  {
    version: '1.25.1',
    date: '2026-12-09',
    level: 'feature',
    title: 'Curto prazo: NCs abertas da FVS por empreiteiro, para levar à semana',
    changes: [
      'Cronograma de curto prazo (1.3): o botão “NCs da FVS” abre, à direita da planilha, as não conformidades abertas da obra na FVS, agrupadas por empreiteiro (abertas, graves, vencidas), com filtros de situação, pavimento e busca. Marque as NCs e use “Levar para a semana N”: cada uma vira uma linha da semana, com o número e a descrição da NC, o local, a empresa do cadastro da obra e o término no prazo da NC.',
      'A linha que veio de uma NC mostra a situação lida da FVS: aberta, resolvida (com a data), encerrada por concessão ou cancelada. Resolvida sugere o Sim, mas quem aponta é a obra; quem encerra a NC é a FVS, com foto e assinatura. A mesma NC não entra duas vezes na mesma semana; “Levar ›” leva a ligação junto para a semana seguinte.',
      'Só leitura da FVS: o Obra 360 não grava nada nela. NC sem empreiteiro na FVS aparece num grupo à parte e não pode ser levada; empreiteiro fora de “Empreiteiros e equipes” da obra é avisado.',
    ],
    commit: 'dc802c1f73f4',
  },
  {
    version: '1.24.1',
    date: '2026-12-09',
    level: 'feature',
    title: 'Central de compras: aba Compras no Dashboard geral, pacotes de compra e etiqueta EQP no Quadro de Restrições',
    changes: [
      'Dashboard geral → Compras (módulo novo “Compras”, liberado por pessoa): as compras previstas de todas as obras liberadas, calculadas na hora a partir da Linha de Balanço. Cada linha é um serviço ligado a um pacote de compra, com a data de “começar até” (véspera útil do início do serviço menos o lead time, em dias úteis no calendário da obra, a mesma conta do quadro), o status (Atrasada, Urgente até 30 dias, Próximos 90 dias, Programada, Em andamento, Concluída), o card do Quadro de Restrições e o responsável. Cartões no topo filtram a lista; filtros por obra, pacote, etiqueta, status, responsável e busca; bloco “Por pacote” com o que se repete em mais de uma obra.',
      '“Criar card” na própria aba abre o formulário do quadro já preenchido (título “Comprar: pacote · serviço”, etiqueta, pacote, serviço, lead time, entrega e começar até); só o responsável fica para escolher. O card entra na aba 1.4 da obra como qualquer outro.',
      'Configurações → Pacotes de compra: cadastro único para todas as obras (nome, etiqueta MAT ou EQP, lead time padrão em dias úteis, palavras para a sugestão, ativo), mantido por quem tem o módulo Compras e pelo administrador.',
      '“Ligar serviços”, na aba Compras e no painel do bloco da Linha de Balanço (1.1): cada serviço recebe um ou mais pacotes, com lead time próprio quando precisar, ou a marca “não precisa de compra”. O sistema sugere o pacote pelas palavras cadastradas e por um serviço de mesmo nome já ligado em outra obra; a sugestão só vira ligação quando alguém confirma. Ligar, trocar e desligar entram no histórico da obra.',
      'Quadro de Restrições (1.4): etiqueta EQP (equipamento comprado ou locado), além de MAT, MO, SST e Método; campo “Pacote de compra” no card, obrigatório quando a etiqueta é MAT ou EQP e a origem é um serviço da Linha de Balanço (se já há pacote cadastrado dessa etiqueta), opcional nos demais; ao escolher o pacote, o lead time é sugerido. Chip do pacote no card e filtro Pacote no quadro. Na aba Obras do Dashboard geral, a dica de “Cards vencidos” passa a dizer também os de “começo atrasado”, o número que o quadro chama de Atrasada.',
      'Dashboard geral em PDF ganha a folha “Compras previstas” para quem tem o módulo; o relatório semanal de sábado cita as compras atrasadas e sem card; a Claudia ganha a ferramenta “listar_compras_previstas” e o manual da central de compras.',
    ],
    commit: '40f878875557',
  },
  {
    version: '1.23.3',
    date: '2026-12-09',
    level: 'fix',
    title: 'Dashboard geral: média de dias para resolver os apontamentos com risco de morte',
    changes: [
      'Dashboard geral, quadro 3.1 Segurança do trabalho: sétimo cartão “Média de dias para resolver risco de morte”, com a média de dias entre o apontamento e a correção dos apontamentos de consequência “Morte” finalizados no período, somando as obras (cada obra pesa pelos finalizados dela). Embaixo, quantos finalizados entraram na conta; “—” quando nenhum foi finalizado no período. Antes esse número só aparecia na tabela por obra e, quando não havia nenhum em aberto, na linha de baixo do cartão “Risco de morte em aberto”.',
      'O mesmo número sai na folha de segurança do PDF do Dashboard geral, no texto que a Claudia lê de cada obra e no e-mail de sábado (coluna “Risco de morte em aberto”, com os finalizados na semana e a média de dias).',
    ],
    commit: '402425a25716',
  },
  {
    version: '1.23.2',
    date: '2026-12-09',
    level: 'fix',
    title: 'Dashboards: o vermelho do checklist de equipamentos leva ao preenchimento pendente',
    changes: [
      'Dashboard geral, quadro 3.2 Checklist de equipamentos: a barra vermelha e o “N vencidos” de cada obra abrem a aba 3.2 dela em “Checklists de hoje”, e cada checklist listado em “vencidos hoje” abre direto o formulário de preenchimento daquele equipamento. Pedido da equipe de SST.',
      'Dashboard da obra (aba 0), quadro 3.2: “N vencidos hoje” abre a aba 3.2 e cada item de “Vencidos hoje” abre o preenchimento.',
      'Aba 3.2: o endereço aceita ?preencher=<equipamento>&checklist=<modelo>. Se o checklist já foi feito hoje, se a pessoa está em modo de consulta ou se ele não existe mais, a tela avisa e fica em “Checklists de hoje”. O PDF dos dashboards não muda.',
    ],
    commit: 'a371712627e1',
  },
  {
    version: '1.23.1',
    date: '2026-12-09',
    level: 'feature',
    title: 'Diário de Obra: mão de obra por função em qualquer obra (Brizz) e ligação a insumo que o Sienge recusa',
    changes: [
      'Configurações da obra → Orçamento do Sienge: o administrador escolhe como a mão de obra do Diário de Obra (2.4) vai ao Sienge nesta obra: por empresa (tipo de equipe, padrão das obras da ATR) ou por função (insumo de mão de obra do orçamento, padrão do Tauá). O Brizz passa a ir por função, como a equipe já lançava à mão no Sienge; pelo Obra 360 o diário saía só com “ATR”, porque as empreiteiras não têm tipo de equipe.',
      'Por função, cada função da lista de presença casa com o insumo do orçamento de mesmo nome, também quando o nome vem com o grupo “Pessoal /” (Pessoal / Pedreiro). As outras o administrador liga em “Ligações com o Sienge”, seção Funções. O equipamento segue como antes: tipo de equipamento nas obras da ATR, insumo no Tauá.',
      'A lista de insumos de mão de obra passa a trazer só insumos de mão de obra: o Sienge recusava o diário quando a função estava ligada a um insumo de outra categoria (“O insumo Operador de maquinário não é do tipo esperado”, Tauá, 08/12). Ligação assim agora bloqueia o envio dizendo a função e o código a trocar, em vez da recusa do Sienge.',
    ],
    commit: 'f5a5fc836a27',
  },
  {
    version: '1.22.2',
    date: '2026-12-08',
    level: 'fix',
    title: 'Longo prazo: início e término da linha de base sempre à vista na Tabela e no painel do bloco',
    changes: [
      'Linha de Balanço (1.1): a Tabela mostra sempre as colunas “Início (linha de base)”, “Término (linha de base)” e “Desvio (dias úteis)”. Antes elas só apareciam com uma linha de base escolhida no seletor.',
      'O painel do bloco (clique ou dois cliques no bloco) ganhou “Início (base)” e “Término (base)”, logo abaixo do início e do término atuais, e o “Desvio” com o nome da linha de base.',
      'Sem linha de base escolhida, as datas vêm da manual mais recente, a mesma do IDP; o seletor diz “IDP e datas: <nome>”. Obra sem linha de base manual mostra “—”.',
    ],
    commit: '4bde3e93baf6',
  },
  {
    version: '1.22.1',
    date: '2026-12-07',
    level: 'feature',
    title: 'Estoque: entrada de nota pela chave da NF-e, conferida com o pedido e lançada no Sienge',
    changes: [
      'Estoque (2.5): botão “Entrada de nota”. O almoxarife bipa ou digita a chave de 44 dígitos da NF-e; o Obra 360 busca a nota no Sienge, acha os pedidos de compra em aberto do fornecedor na obra e confronta cada insumo: quantidade, custo unitário, custo total e frete.',
      'Bateu tudo: “Salvar entrada” lança a nota de compra no Sienge ligada às entregas do pedido, e os insumos entram no estoque. O financeiro completa o resto da nota no Sienge, como hoje.',
      'Não bateu: a tela mostra o que está diferente em cada insumo, nada vai ao Sienge, e “Avisar o Suprimentos” manda um e-mail a quem tem “Aviso de divergência de nota” marcado em Configurações → Acessos.',
      'A mesma nota não entra duas vezes: nota já lançada no Obra 360 ou já existente no Sienge para o fornecedor é barrada antes de qualquer gravação.',
      'Aba “Entradas” no Estoque com o histórico das notas conferidas, lançadas e divergentes. Quadro de entradas de nota no Dashboard geral, na aba 0, no PDF e no resumo semanal; a Claudia responde sobre as notas de cada obra.',
    ],
    commit: '6e6d9f91fa38',
  },
  {
    version: '1.21.1',
    date: '2026-12-05',
    level: 'feature',
    title: 'Tauá no Sienge da Dreamis: Diário de Obra, Estoque e orçamento',
    changes: [
      'Configurações da obra: o administrador escolhe de qual Sienge é a obra, ATR ou Dreamis (Tauá), junto com o empreendimento. As obras da ATR seguem como antes.',
      'Diário de Obra no Tauá: vai ao Sienge da Dreamis, com a mão de obra por função (o insumo de mão de obra do orçamento, como Pedreiro e Carpinteiro) e o equipamento pelo insumo de equipamento, os mais usados primeiro. Em “Ligações com o Sienge”, o administrador liga as funções sem insumo de mesmo nome.',
      'O login do Sienge vale por Sienge: no Tauá, cada pessoa liga o login da Dreamis, guardado à parte do da ATR.',
      'Estoque (2.5) e “Buscar do Sienge” da visão Custos leem o Sienge da obra: no Tauá, a posição, as saídas e o orçamento vêm da Dreamis.',
    ],
    commit: 'dc6cdaaa1f07',
  },
  {
    version: '1.20.1',
    date: '2026-12-05',
    level: 'feature',
    title: 'Modelo federado: níveis, medição de área, filtro de elementos, seleção de vários e relatório em Excel',
    changes: [
      'Modelos do Orçamento 4D: cada disciplina só é baixada quando é ligada (na primeira visita, só a Arquitetura), e as ligadas ficam lembradas por obra. Novos botões “Ligar todas” e “Desligar todas”; desligada, a disciplina some por padrão.',
      'Níveis: o contorno de cada pavimento em volta do prédio, com o nome e a elevação. Caixa de corte de um pavimento até outro. Grade do chão e tela cheia na barra do canto da cena.',
      'Medir: área de um polígono (com o perímetro), trava ortogonal na vertical ou ao longo das paredes e Ctrl+Z para desfazer. Atalhos C, M, A, O, N, G e F.',
      'Painel da peça com a unidade de cada quantitativo e a aba Orçamento: a linha da planilha a que a peça está ligada, a quantidade e o insumo do Sienge.',
      'Shift+clique (ou Ctrl/⌘) soma peças à seleção; “Filtrar elementos” procura por grupo, pavimento e texto. O resumo mostra volume, área e comprimento, divide por grupo, tipo e pavimento e baixa o relatório em Excel.',
      'Arquivos IFC → Quantitativo: pavimentos de baixo para cima, consulta de elementos recolhida com 25 a 500 por página e exportação em Excel, inclusive de todos os elementos do filtro.',
    ],
    commit: 'a7af02c4153a',
  },
  {
    version: '1.19.1',
    date: '2026-12-04',
    level: 'feature',
    title: 'Médio prazo: lista de predecessoras na célula e cronograma em tela cheia',
    changes: [
      'Médio prazo (aba 1.2): ao editar a célula Predecessoras, abre embaixo dela a lista das tarefas com Id e nome, já na altura da tarefa. Um clique inclui a predecessora, outro clique tira; digitar o Id ou parte do nome filtra. O tipo do vínculo (TI, II, TT, IT) se escolhe no topo da lista.',
      'A lista também abre pela seta que aparece na célula e por Alt+↓; ↑ ↓ e Enter escolhem pelo teclado. A defasagem continua escrita depois do número (5II+2 dias).',
      'Botão “Tela cheia” na barra do cronograma (e na barra de status): a tabela e o Gantt ocupam a tela inteira, sem a lateral e as bordas do navegador. Esc ou “Sair da tela cheia” voltam.',
    ],
    commit: 'c3f30b4a66e0',
  },
  {
    version: '1.18.1',
    date: '2026-12-04',
    level: 'feature',
    title: 'Histograma: efetivo só pela lista de presença, com guia, e Diário de Obra ligado a ele',
    changes: [
      'Histograma (aba 2.2): o efetivo agora entra só pela lista de presença, de manhã e à tarde, com avulso para quem não está no portal. Saíram o lançamento de empresa, função e quantidade à mão e o “Repetir o último dia”.',
      'A aba virou uma página só: no alto, um guia que explica cada passo e de onde vem cada dado; logo abaixo, a lista de presença; embaixo, o efetivo do dia, os cartões, o histograma e os rankings de sempre.',
      'Copiar a lista faz o efetivo do dia ficar igual a ela, bloqueados incluídos. Para corrigir, ajuste a lista e copie de novo.',
      'Diário de Obra (aba 2.4): a mão de obra vem da lista de presença do dia e não se edita mais no diário; o link leva à lista. O diário só vai ao Sienge quando o dia tem efetivo.',
    ],
    commit: 'c2dc38fe06c8',
  },
  {
    version: '1.17.1',
    date: '2026-12-04',
    level: 'feature',
    title: 'Histograma: lista de presença com a documentação de cada pessoa',
    changes: [
      'Histograma (aba 2.2): visão “Lista de presença”. O almoxarife escolhe manhã ou tarde e marca quem está na obra, entre os funcionários da obra no portal de documentação ou como avulso (nome, empresa e função).',
      'Cada pessoa aparece com a marca da documentação: ✅ liberado, ⭕ com ressalva, ❌ bloqueado ou sem cadastro, 🟡 falta a integração nesta obra, com o motivo (documento vencido, ressalva, integração).',
      '“Copiar a lista” monta a mensagem pronta para colar no grupo da obra, com as pessoas por empresa, a legenda e o código da lista. Corrigiu depois? Copie de novo: sai a “Lista de presença corrigida” com o que mudou.',
      'A lista copiada preenche sozinha a Folha do dia (uma linha por empresa e função). Linha que você editar à mão fica como está.',
      'Marca trocada à mão pede motivo. Se alguém não liberado for marcado como liberado, sai e-mail para quem está em “Aviso da lista de presença” (nova opção na grade de acessos) e para quem montou a lista. A lista colada no grupo também é conferida, e a pessoa editada no WhatsApp para liberada gera o mesmo e-mail.',
    ],
    commit: 'f21eb27c7311',
  },
  {
    version: '1.16.1',
    date: '2026-12-03',
    level: 'feature',
    title: 'Linha de Balanço: imprimir em A3',
    changes: [
      'Linha de Balanço (aba 1.1): botão “Imprimir”, ao lado de “Tabela” (ou Ctrl+P), imprime o gráfico em A3 deitada ou salva em PDF com o nome “Linha de Balanço <obra> - <data>”.',
      'A folha sai como a tela está: período, serviços e locais dos filtros (escritos no cabeçalho), linha de base escolhida (barra fina cinza sob cada bloco) e caminho crítico, quando ligado (contorno vermelho).',
      'No topo, os cartões de duração da linha de base e do planejamento, previsto até hoje, medido e IDP. À direita, o quadro dos pacotes com cor, início, término e % medido. No gráfico, a linha de hoje, as medições M1, M2… e o círculo vermelho nos blocos atrasados.',
      'Até 40 locais cabem numa folha; acima disso, a folha seguinte repete o cabeçalho e a régua, sem partir um local, e o rodapé diz “Folha n de m”.',
    ],
    commit: 'fed1e1adb806',
  },
  {
    version: '1.15.1',
    date: '2026-12-03',
    level: 'feature',
    title: 'Linha de Balanço: pergunta se atualiza quando o fluxo muda, e lista de predecessoras com todos os blocos',
    changes: [
      'Linha de Balanço (aba 1.1): quando um fluxo lançado na obra é alterado, a tela pergunta se atualiza e mostra o que muda: blocos novos, durações, predecessoras, nomes e blocos que andam em cascata. Só vai para a obra o que mudou no fluxo; o ajuste feito à mão fica.',
      'Antes de atualizar, o sistema guarda uma linha de base automática. Blocos já iniciados não mudam de duração. Serviço que saiu do fluxo continua na obra, a não ser que você marque para excluir os blocos não iniciados.',
      '“Agora não” fecha a pergunta até o fluxo mudar de novo. No editor do fluxo, depois de salvar, o aviso “Atualizar a Linha de Balanço” leva direto à pergunta.',
      'Painel do bloco: a lista de predecessoras rola até o último bloco da obra, inclusive os de outro fluxo, como as fachadas. O bloco que fecharia um ciclo aparece apagado, com o motivo.',
    ],
    commit: 'a716d25a43fa',
  },
  {
    version: '1.14.1',
    date: '2026-12-03',
    level: 'feature',
    title: 'Médio prazo: data de início do projeto; Linha de Balanço: nova tarefa, remover folgas, excluir vários e duração em meses',
    changes: [
      'Cronograma do mês (aba 1.2) e Gantt de legalização: botão “Projeto”, ao lado de “Informações”, abre as Informações do projeto, como no MS Project. Defina a data de início e toda tarefa sem predecessora que ainda não começou passa a começar nela; se a rede exigir data posterior, ela prevalece. Antes de aplicar, a janela diz quantas tarefas mudam de data.',
      '“Não iniciar antes de” depois da data segura a tarefa; antes dela, a tarefa vai para a data de início. Data real e “Deve iniciar em” não mudam. A barra de status mostra o início do projeto, e a exportação para o Project leva a data.',
      'Linha de Balanço (aba 1.1): os cartões “Serviços” e “Locais” deram lugar a “Duração da linha de base” e “Duração do planejamento”, em meses, com as datas e a diferença entre as duas.',
      'As mesmas durações aparecem no Dashboard da obra (aba 0), no Dashboard geral, nos dois PDFs, no resumo semanal por e-mail e no que a Claudia responde.',
      'Linha de Balanço: botão “Nova tarefa” cria um bloco à mão, sem lançar fluxo (serviço existente ou novo, local, início, duração e predecessora), bom para os pavimentos que não se repetem. Duplo clique numa área vazia do gráfico abre a mesma janela com o local e o dia.',
      'Linha de Balanço: botão “Remover folgas” recalcula o cronograma, com cada bloco não iniciado começando logo depois das predecessoras. Antes, mostra o que muda e guarda uma linha de base automática; Ctrl+Z desfaz.',
      'Linha de Balanço: para excluir vários blocos de uma vez, marque com Ctrl+clique (⌘+clique no Mac) ou Shift+clique, ou pelas caixas da Tabela, e use “Excluir” (ou a tecla Delete). Bloco já medido fica de fora.',
    ],
    commit: '120139d0efbb',
  },
  {
    version: '1.13.1',
    date: '2026-12-02',
    level: 'feature',
    title: 'Médio prazo: mover linhas e ordenar por início',
    changes: [
      'Cronograma do mês (aba 1.2) e Gantt de legalização: com a edição liberada, arraste a linha pela coluna Id e solte onde aparecer o filete azul. O resumo leva as subtarefas, e com várias linhas selecionadas vai o intervalo inteiro. A linha entra no nível da linha de destino.',
      'Setas ↑ e ↓ na barra, ao lado de Recuar, ou Alt+Shift+↑ e ↓: as linhas selecionadas sobem ou descem uma posição.',
      'Botão “Ordenar por início”: cada grupo fica em ordem de data de início, como o Classificar do Project. Grupos, datas e vínculos não mudam; o Id das predecessoras se renumera sozinho.',
      'Tudo é salvo sozinho e se desfaz com Ctrl+Z.',
    ],
    commit: '7c52c32c6172',
  },
  {
    version: '1.12.3',
    date: '2026-12-02',
    level: 'fix',
    title: 'Estoque: leitura pela câmera também no iPhone',
    changes: [
      'Estoque (aba 2.5), tela “Bipar saída”: o botão “Ligar câmera” passa a funcionar no Safari do iPhone (e no Firefox), que não têm o leitor de código do navegador. Lê o QR das etiquetas do Obra 360 e o código de barras das embalagens. No Android nada muda.',
      'Na primeira vez o iPhone pede permissão para usar a câmera. Código de barras na vertical precisa do celular virado na mesma direção.',
    ],
    commit: '848b2d8ff5a8',
  },
  {
    version: '1.12.2',
    date: '2026-12-02',
    level: 'fix',
    title: 'Custos do longo prazo pelos pesos do Prevision (Atmos e Essenza)',
    changes: [
      'Atmos e Essenza: os itens do orçamento do Sienge na visão Custos estão apropriados pelos pesos do Prevision. Cada item é repartido entre os pacotes de serviço na mesma proporção que no Prevision, e os indiretos (canteiro, equipe local, engenharia, equipamentos) aparecem repartidos por todos os pacotes. Com todos os pacotes com custo, o avanço físico e o IDP passam a ser pesados por custo.',
      'Pacote que não tem custo no Prevision ganhou o item “Sem custo no Prevision (peso zero)”, de R$ 0,00; digitar um valor na linha do pacote troca esse zero.',
      '“Buscar do Sienge”: o item repartido entre vários pacotes continua repartido numa nova busca; se o valor mudou no Sienge, o valor novo é dividido na mesma proporção de antes. Ao trocar o nível de detalhe, a linha nova herda a repartição do grupo.',
      'A Claudia explica a carga dos pesos do Prevision, o que ficou não apropriado e por que o IDP mudou.',
    ],
    commit: 'e6c537a2f869',
  },
  {
    version: '1.12.1',
    date: '2026-12-01',
    level: 'feature',
    title: 'Claudia lê a FVS e correções da entrada pelo Portal',
    commit: 'da6c289311a1',
    changes: [
      'A Claudia geral (administradores) passa a consultar a FVS de qualquer obra: painel de fichas e NCs, cada ficha, cada NC, as datas de liberação do cronograma da FVS, a evolução mês a mês e a auditoria PQT. Só lê: fichas, NCs e datas continuam sendo lançadas na própria FVS.',
      'Entrada pelo Portal: depois de entrar, o sistema só leva a pessoa de volta a uma página do próprio Obra 360; um link montado para mandar a outro site cai na lista de obras.',
      'Configurações, “Cadastrar usuário”: se o e-mail já tinha uma conta criada fora do Obra 360 que o Portal vai recusar, aparece o aviso “cadastrado, mas ainda não entra”, para chamar o Thiago.',
      'Saiu do banco a tabela dos antigos pedidos de acesso da tela de login (nome, e-mail e mensagem), sem uso desde a V1.6.1.',
    ],
  },
  {
    version: '1.11.2',
    date: '2026-12-01',
    level: 'fix',
    title: 'Estoque: explicação de como usar o leitor de código de barras na tela de bipar',
    changes: [
      'Estoque (aba 2.5), tela “Bipar saída”: logo abaixo do campo do código entrou o quadro “Como usar o leitor de código de barras”, no celular e no computador. Ele explica que o leitor não precisa ser conectado na tela (funciona como um teclado), o selo “Pronto para bipar”, que a etiqueta QR do Obra 360 pede leitor 2D e o que fazer quando a leitura não entra.',
      'No celular, o quadro fecha sozinho na primeira bipada, para a lista de bipados aparecer. Fechar o quadro devolve o cursor ao campo do código.',
    ],
    commit: 'ff5aebb9a216',
  },
  {
    version: '1.11.1',
    date: '2026-12-01',
    level: 'feature',
    title: 'Checklist de equipamentos: tela do dia, mensal de 30 dias, relatório em PDF e aviso de embargo',
    changes: [
      'Checklist de equipamentos (aba 3.2): a seção “Checklists de hoje” mostra lado a lado o que falta fazer e o que já foi feito (primeiro os de hoje). Dá para marcar vários pendentes e dar baixa de uma vez (“não se aplica”); eles ficam guardados em “Baixa: não se aplica”.',
      'O checklist mensal vence quando a última inspeção passa de 30 dias, e não mais na virada do mês. O cartão virou “Mensais vencidos”.',
      'A liberação não tem prazo nem cobrança: não aparece como pendente e pode ser registrada de novo a cada situação (equipamento chegou, voltou da manutenção).',
      'Botão “Relatório em PDF”: as inspeções do período com as respostas, as tratativas do TST, as fotos e a assinatura do operador, para apresentar à fiscalização.',
      'Quando o mesmo item sai não conforme em 3 inspeções seguidas, os TSTs e os engenheiros da obra recebem um e-mail de embargo do equipamento. O engenheiro é marcado em Configurações → Usuários, na liberação nova “Aviso de embargo”.',
    ],
    commit: '0139372790ef',
  },
  {
    version: '1.10.2',
    date: '2026-12-01',
    level: 'fix',
    title: 'Linha de Balanço: avanço esperado pela linha de base no cartão “Avanço físico”',
    changes: [
      'Linha de Balanço (aba 1.1): o cartão “Avanço físico” passa a mostrar, além do real e do previsto até hoje, a “Linha de base até hoje”: o avanço que a linha de base esperava para hoje e a diferença do real em pontos.',
      'O mesmo número aparece no quadro “Avanço físico da obra” das Medições e nas respostas da Claudia sobre a Linha de Balanço.',
    ],
    commit: '114246c8ebd5',
  },
  {
    version: '1.10.1',
    date: '2026-12-01',
    level: 'feature',
    title: 'Quadro de Restrições: etiqueta obrigatória (MAT, MO, SST, Método) e filtro por etiqueta',
    changes: [
      'Toda restrição nova precisa de uma etiqueta: MAT (material), MO (mão de obra), SST (segurança do trabalho) ou Método. Ela é escolhida ao criar, no quadro, no médio prazo, no Gantt de legalização e na Linha de Balanço, e troca no card aberto.',
      'Filtro “Etiqueta” no topo do Quadro de Restrições (aba 1.4): ligue uma ou várias para ver só esses cards. “Sem etiqueta” mostra os cards criados antes, para classificar.',
      'A Claudia pede a etiqueta ao cadastrar restrições, e os dashboards (aba 0, geral, PDF e relatório de sábado) mostram as restrições em aberto e vencidas por etiqueta.',
    ],
    commit: '9b7534c30779',
  },
  {
    version: '1.9.1',
    date: '2026-12-01',
    level: 'feature',
    title: 'Médio prazo: visão por semana e realce do caminho crítico na tabela',
    changes: [
      'Cronograma do médio prazo (aba 1.2): botões “Dias”, “Semanas” e “Meses” na barra de cima trocam a escala do Gantt. Em “Dias”, a faixa de cima mostra as semanas (“30/11 a 06/12”), como no Project.',
      '“Esta semana”, ao lado de “De” e “até”, deixa só as tarefas com algum dia na semana, de segunda a domingo; as setas andam uma semana para trás ou para a frente e levam o Gantt até a segunda-feira.',
      'Nova lista “Realçar”, como no Project: “Caminho crítico” pinta de amarelo na tabela as tarefas críticas, sem esconder as outras. Também realça atrasadas, não iniciadas e as demais situações do filtro, e sai na impressão.',
    ],
    commit: 'de9668d7f255',
  },
  {
    version: '1.8.3',
    date: '2026-12-01',
    level: 'fix',
    title: 'Claudia: passa a ler a Linha de Balanço no longo prazo',
    changes: [
      'A Claudia lê os serviços da Linha de Balanço (aba 1.1), com início, fim, locais, medido e previsto. Antes ela olhava só o plano do Planejador e dizia “a obra não tem plano de longo prazo” em obras como o Tauá.',
      'O radar da Claudia não mostra mais “Sem plano de longo prazo” para obra que tem a Linha de Balanço lançada.',
      'Ao cadastrar uma restrição sem dizer o que ela trava, a Claudia sugere o primeiro serviço do assunto (por exemplo, “ELE - Infra de teto” para a contratação de elétrica), com a data de entrega que resulta dele.',
    ],
    commit: '067ead944b72',
  },
  {
    version: '1.8.2',
    date: '2026-12-01',
    level: 'fix',
    title: 'Estoque: correção da aba que não abria no Blentt',
    changes: [
      'A aba 2.5 do Blentt não abria (“Não foi possível carregar o estoque da obra”): insumos com polegada no nome, como “Porca sextavada 1/4"”, atrapalhavam a ligação com o cadastro de insumos.',
      'Quando duas obras são lidas ao mesmo tempo (no Dashboard geral, por exemplo), um insumo de mesmo nome nas duas não derruba mais a leitura.',
    ],
    commit: '22372dc57c3f',
  },
  {
    version: '1.8.1',
    date: '2026-12-01',
    level: 'feature',
    title: 'Dashboards com todos os dados: prazo, custo, qualidade e SST, histograma, produtividade e Diário de Obra',
    changes: [
      'Novo quadro “Prazo · Custo · Qualidade · SST” no Dashboard geral: uma linha por obra com os números e a cor de cada pilar.',
      'Novo quadro Custo: orçamento apropriado na Linha de Balanço, valor agregado × planejado e desvio (em reais só para quem não é do papel consulta).',
      'Histograma no Dashboard geral e na aba 0: efetivo ao longo do período, todas as empresas e todas as funções, com homens-dia, média, pico e observações.',
      'Produtividade: todos os serviços medidos (quantidade, produção por homem-dia, melhor e pior lançamento), profissionais × ajudantes, empreiteiros e serviços a medir.',
      'Novo quadro 2.4 Diário de Obra: diários enviados ao Sienge, rascunhos e recusas, dias úteis com diário, clima, chuva, turnos, atividades, ocorrências, equipamentos e fotos.',
      'Tudo também no PDF dos dois dashboards e no que a Claudia lê do Dashboard geral.',
    ],
    commit: '15f70fe0aee7',
  },
  {
    version: '1.7.1',
    date: '2026-12-01',
    level: 'feature',
    title: 'Relatório semanal por e-mail com todos os indicadores',
    changes: [
      'O e-mail de sábado volta a sair: entre 14/11 e 28/11 um defeito no servidor impedia o envio automático.',
      'O relatório traz todos os indicadores das obras na semana: oito cartões com a comparação contra a semana anterior, quem cumpriu planejamento, histograma, produtividade e Diário de Obra, e as tabelas de Prazo, Controles de obra, SST e Uso do sistema.',
      'Até oito pontos de atenção e os botões para abrir o Dashboard geral e o PDF da semana.',
      'Se o servidor estiver fora do ar no sábado, o envio tenta de novo até segunda às 08:00, sem mandar duas vezes.',
      'Em Configurações → Usuários, embaixo da chave “Resumo semanal”, aparece quando saiu o último relatório automático ou se o do sábado não saiu.',
    ],
    commit: 'a13b2a25c09d',
  },
  {
    version: '1.6.1',
    date: '2026-12-01',
    level: 'feature',
    title: 'Entrada só pelo Portal Inteligência',
    changes: [
      'O Obra 360 abre só pelo Portal Inteligência, o login único dos sistemas da ATR: a tela de login e o botão “Continuar com o Google” saíram.',
      'Quem abre um link do Obra 360 sem estar logado vai ao Portal e, depois de entrar, volta para a página que tinha aberto.',
      '“Sair do sistema” volta ao Portal. Quem não tem acesso pede pelo Portal; o “Solicitar acesso” saiu.',
      'Quem o Portal libera e ainda não tinha cadastro entra como consulta, sem obra, e aparece para o admin em Configurações, em “Aguardando liberação”.',
    ],
    commit: '84092baa1615',
  },
  {
    version: '1.5.1',
    date: '2026-12-01',
    level: 'feature',
    title: 'FVS no menu da obra',
    changes: [
      'Novo item “2.6 · FVS” no fim do grupo Controles de obra: abre a FVS (fichas de verificação, NCs e auditoria PQT) numa aba nova, com o mesmo login do Portal.',
      'A FVS continua sendo um sistema à parte; quem libera o acesso a ela é o Portal.',
    ],
    commit: '0641a914c4e8',
  },
  {
    version: '1.4.1',
    date: '2026-12-01',
    level: 'feature',
    title: 'Estoque: saída bipada lançada no Sienge',
    changes: [
      'Novo botão “Bipar saída” na aba 2.5: o almoxarife bipa os insumos que saem e registra a saída direto no Sienge, num movimento só.',
      'Tipo de saída “Consumo” por padrão, com opção de escolher outro, e apropriação de cada insumo sugerida pelo Sienge e trocável pela busca no orçamento.',
      'Cada envio fica registrado no Obra 360 e o mesmo lote não é lançado duas vezes. A entrada continua chegando pela nota fiscal no Sienge.',
    ],
    commit: '688e8d60dd93',
  },
  {
    version: '1.3.1',
    date: '2026-12-01',
    level: 'feature',
    title: 'Versão do sistema na lateral e histórico de versões',
    changes: [
      'A lateral mostra, logo abaixo do menu, a versão que está no ar e o dia em que ela foi publicada.',
      'Configurações ganha a seção “Versões do sistema”, com o que mudou em cada publicação (só administradores).',
    ],
    commit: '6bdde14828de',
  },
  {
    version: '1.2.2',
    date: '2026-11-30',
    level: 'fix',
    title: 'Estoque: leitura do Sienge corrigida pela resposta real',
    changes: ['Nome do insumo, valor das movimentações e insumo sem preço passam a vir certos do Sienge.'],
    commit: '2297300292af',
  },
  {
    version: '1.2.1',
    date: '2026-11-30',
    level: 'feature',
    title: 'Estoque: posição lida sempre do Sienge',
    changes: [
      'Posição, Movimentações, Análises, o quadro do Dashboard geral e a Claudia leem saldo e custo médio do Sienge.',
      'Sem leitura do Sienge, a aba mostra o motivo em vez de um saldo próprio.',
      'Bipagem e ajuste de contagem desligados até a saída gravar no Sienge.',
    ],
    commit: '4eec66e285df',
  },
  {
    version: '1.1.2',
    date: '2026-11-30',
    level: 'fix',
    title: 'Médio prazo: recursos em ordem alfabética e filtro “Sem recurso”',
    changes: [
      'Recursos da obra em ordem alfabética nas listas do médio prazo.',
      'A escolha do recurso na célula é gravada na hora.',
      'Filtro “Sem recurso” no cronograma.',
    ],
    commit: 'ed2addc1cdd5',
  },
  {
    version: '1.1.1',
    date: '2026-11-30',
    level: 'major',
    title: 'Primeira versão numerada: Obra 360 no domínio da ATR',
    changes: [
      'Sistema em obra360.atrincorporadora.com.br, no servidor da ATR, com cada publicação presa a um commit.',
      'Novo módulo 2.5 Estoque (primeira versão).',
      'Histograma: a Empresa passa a vir do cadastro de empreiteiros da obra.',
    ],
    commit: '9e9bf3cd8a59',
  },
];

/** A versão deste código: a que está rodando. */
export const CURRENT_VERSION: AppVersion = APP_VERSIONS[0];

const VERSION_PATTERN = /^([1-9]\d*)\.([1-9]\d*)\.([1-9]\d*)$/;

/** "1.3.1" → [1, 3, 1]; nulo fora do formato (zero não existe: a contagem começa em 1). */
export function parseVersion(text: string): [number, number, number] | null {
  const match = VERSION_PATTERN.exec(text);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

/** "1.3.1" → "V1.3.1". */
export const formatVersion = (version: string) => `V${version}`;

/** "2026-12-01" → "01/12/2026". */
export const formatVersionDate = (date: string) => date.split('-').reverse().join('/');

/** A próxima versão: sobe o número do nível e volta a 1 os da direita. */
export function bumpVersion(version: string, level: VersionLevel): string {
  const parsed = parseVersion(version);
  if (!parsed) throw new Error(`Versão fora do formato A.B.C: ${version}`);
  const [a, b, c] = parsed;
  if (level === 'major') return `${a + 1}.1.1`;
  if (level === 'feature') return `${a}.${b + 1}.1`;
  return `${a}.${b}.${c + 1}`;
}

/** Que nível leva de `previous` a `next`, ou nulo se o salto não segue a regra (pulou número, não voltou a 1,
 * desceu). */
export function versionStep(previous: string, next: string): VersionLevel | null {
  for (const level of ['major', 'feature', 'fix'] as const) if (bumpVersion(previous, level) === next) return level;
  return null;
}
