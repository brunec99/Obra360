import type { ManualSection } from './types';

/** Manual do Planejamento de vagão (lista e detalhe do vagão; sem número no menu desde 12/11/2026, abre
 * pela aba 1.1), do Quadro de Restrições (aba 1.4, antes "Lista de pendência") e das telas de apoio Dívidas e
 * Integrações (Prevision). Escrito a partir do código dos componentes, dos tours e do README em
 * 29/10/2026; quando o tour ou a documentação divergiam do código, valeu o código. */
export const sections: ManualSection[] = [
  {
    id: 'vagoes-conceitos',
    title: 'O que é um vagão, sequência, takt e terminalidade',
    summary:
      'Planejamento de vagão (antiga aba 2; botão da aba 1.1): vagão como período de takt, sequência, calendário, anterior e seguinte, status e terminalidade.',
    keywords: [
      'vagão',
      'planejamento de vagão',
      'onde fica o planejamento de vagão',
      'vagão sumiu do menu',
      'aba 2',
      'o que é vagão',
      'sequência de produção',
      'takt',
      'dias úteis',
      'dias corridos',
      'terminal',
      'terminalidade',
      'takt vencido',
      'vagão anterior',
      'predecessor',
      'sucessor',
      'status do vagão',
      'com restrição',
      'em produção',
    ],
    screen: 'vagoes',
    body: `## Planejamento de vagão (botão da aba 1.1)

Desde 12/11/2026 o "Planejamento de vagão" **não tem mais item nem número no menu lateral**: abre pelo botão **"Planejamento de vagão"** dentro da aba 1.1, "Cronograma de longo prazo", para quem tem o módulo Vagões. Antes ele era a aba 2, "Planejamento de vagão e lista de pendência", que tinha duas visões trocadas por um seletor no cabeçalho; esse seletor deixou de existir. A outra visão, a "Lista de pendência", virou o **"Quadro de Restrições"**, aba 1.4, com item próprio no menu (veja a seção "Quadro de Restrições"). O planejamento de vagão organiza a produção da obra em **vagões**. Um vagão é um **período fixo de takt** dentro de uma sequência de produção: ele tem um marco inicial e um marco final e reúne as atividades previstas entre essas datas. O vagão **não tem pavimento próprio**: o local (pavimento, zona ou frente) pertence a cada atividade, e um mesmo vagão pode reunir atividades de pavimentos e zonas diferentes.

### Sequência de produção

A sequência é a fila de vagões de uma frente de produção. Ela define o **takt padrão** (de 1 a 365 dias) e o **calendário**: em "Dias corridos" todos os dias contam; em "Dias úteis (segunda a sexta)" a duração do vagão conta só de segunda a sexta, sem feriados. A duração do takt de cada vagão não é digitada: ela sai das datas do período, contadas no calendário da sequência. O selo no quadro de cada sequência mostra "Takt N dias corridos" ou "Takt N dias úteis".

O takt padrão e a data de início do primeiro vagão de uma sequência são alterados em "Configurações da obra" (grupo Apoio), nos campos "Takt em dias" e "Início do primeiro vagão", com o botão "Salvar". A data de início só é usada pela atualização do Prevision, para posicionar os vagões novos quando ainda não há vagão liberado.

### Vagão anterior e vagão seguinte

Os vagões de uma sequência formam uma cadeia: cada vagão tem no máximo um anterior (predecessor) e um seguinte (sucessor). Só o primeiro da sequência fica sem anterior, e o período de um vagão precisa começar depois do fim do anterior, sem sobreposição. O anterior é a **base da liberação** do vagão: a liberação normal depende de ele ser terminal. No detalhe do vagão, os quadros "← Vagão anterior" e "Vagão seguinte →" são atalhos para os vizinhos; o primeiro mostra "Primeiro vagão da sequência" e o último, "Último vagão planejado".

### Terminalidade

O fim do takt não conclui o vagão. Um vagão é **terminal** quando, ao mesmo tempo:

- tem ao menos uma atividade marcada como obrigatória;
- todas as atividades obrigatórias estão com 100% e status "Concluída";
- todos os critérios de terminalidade obrigatórios foram confirmados;
- não há pendência aberta marcada com "Bloqueia terminalidade";
- não há restrição aberta marcada com "Bloqueia terminalidade".

Um vagão sem atividade nunca vira terminal: a tela avisa "Nenhuma atividade neste período. O vagão ainda não pode ser terminal."

### Status do vagão

- **Não iniciado**: nada foi executado.
- **Em produção**: alguma atividade avançou ou mudou de status.
- **Com restrição**: há restrição aberta que bloqueia a execução ou a terminalidade.
- **Terminal**: todas as condições acima atendidas.

A marca **"Takt vencido"** no detalhe (e "Atrasado" na coluna "Prazo" da lista) aparece quando o período acabou e o vagão ainda não é terminal. Ela sinaliza atraso, mas não impede concluir o vagão depois. A marca "passado" indica apenas que o período já terminou.

### Quem vê esta tela

O Planejamento de vagão é um módulo liberado por pessoa: aparece para administradores, para quem desenvolve o sistema e para quem recebeu o módulo "Vagões" liberado pelo administrador em Configurações → Usuários → Módulos. Desde 12/11/2026 essa liberação **não vale mais para o Quadro de Restrições**, que tem módulo próprio. Quem não tem o módulo não vê o botão "Planejamento de vagão" na aba 1.1 e, abrindo o endereço, é levado ao Dashboard da obra (aba 0). O perfil Consulta vê tudo, mas não tem nenhum botão de ação; planejador, gestor e admin registram. Algumas ações exigem gestor ou admin, indicadas nas seções seguintes.`,
  },
  {
    id: 'vagoes-lista',
    title: 'Lista de vagões: criar sequência, vagão e local; indicadores e colunas',
    summary:
      'Como usar a tela do Planejamento de vagão (antiga aba 2): botões Criar sequência, Criar vagão e Cadastrar local, indicadores, Mostrar passado e colunas.',
    keywords: [
      'criar sequência',
      'criar vagão',
      'cadastrar local',
      'lista de vagões',
      'mostrar passado',
      'indicadores',
      'vagões planejados',
      'dívidas abertas',
      'marco inicial',
      'marco final',
      'número do vagão',
      'local',
      'pavimento',
      'abrir vagão',
      'como funciona',
    ],
    screen: 'vagoes',
    body: `## A tela do Planejamento de vagão

Chega-se a ela pelo botão "Planejamento de vagão" da aba 1.1 (Cronograma de longo prazo). A tela abre com a descrição dela, um botão de ajuda "Como funciona" (explicação "Como funciona: vagões e terminalidade", que fecha com Esc ou clicando fora) e a barra de ações. Na lateral ficam os grupos de abas numeradas (o Planejamento de vagão não é um deles) e, em Apoio, as telas de apoio da obra (Dívidas, Integrações, Configurações da obra e outras).

### Barra de ações (planejador, gestor e admin)

O perfil Consulta não vê a barra. Cada botão abre um formulário na lateral, com "Salvar" e "Cancelar"; o sucesso fecha a gaveta e mostra um aviso, e o erro aparece dentro da gaveta, perto dos campos.

- **"Criar sequência"**: campos "Nome da sequência", "Takt padrão (dias)" (1 a 365, padrão 5) e "Calendário" ("Dias corridos" ou "Dias úteis (segunda a sexta)"). Sem nenhuma sequência na obra, este é o botão em destaque e a tela mostra "Nenhum vagão planejado".
- **"Criar vagão"**: campos "Sequência", "Número do vagão" (inteiro positivo, sem repetir na sequência), "Vagão anterior" ("Primeiro da sequência" ou o último vagão de uma sequência), "Marco inicial", "Marco final previsto" e "Responsável" (alguém com acesso à obra). Ao salvar, o detalhe do vagão abre.
- **"Cadastrar local"**: campo "Nome do local / zona". Cadastra um pavimento, zona ou frente; é desta lista que se escolhe o local ao adicionar uma atividade. O nome não pode se repetir na obra ("Local já cadastrado.").

### Regras ao criar um vagão

- Se a sequência já tem vagões, é obrigatório escolher o último como "Vagão anterior" ("Selecione o último vagão como predecessor."). Só o último vagão de cada sequência aparece na lista de anteriores.
- O período precisa começar depois do fim do anterior, da mesma sequência ("O período deve começar após o predecessor da mesma sequência.").
- O "Marco final previsto" não pode ser antes do "Marco inicial", e o período precisa conter ao menos um dia de produção no calendário da sequência; em dias úteis, um vagão só de sábado e domingo é recusado ("O período precisa conter dias de produção.").

### Indicadores

Quatro cartões: "Vagões planejados" (total da obra), "Terminais", "Takt vencido" (período encerrado sem terminalidade) e "Dívidas abertas" (dívidas de terminalidade ainda por resolver, incluindo as vencidas).

### "Mostrar passado"

Vagões cujo período terminou antes de hoje ficam ocultos para a lista ficar curta. A caixa "Mostrar passado" só aparece quando existe vagão passado, junto do aviso "N vagões encerraram antes de hoje". Marcada, eles voltam esmaecidos, com a marca "passado".

### Quadros e colunas

Cada quadro é uma sequência, com o selo do takt padrão e do calendário. Cada linha é um vagão:

- **Vagão**: "Vagão 01", "Vagão 02" e assim por diante. Clique no nome para abrir o detalhe.
- **Período previsto**: marco inicial e "até" o marco final.
- **Atividades**: quantas atividades o vagão tem.
- **Progresso**: média do progresso das atividades, ponderada pelo peso de cada uma.
- **Status**: Não iniciado, Em produção, Com restrição ou Terminal.
- **Prazo**: "Atrasado" (período acabou sem terminalidade), "Encerrado" (terminal) ou "Dentro do prazo".
- **Liberação**: "Inicial", "Normal", "Excepcional" ou "Aguardando" quando o vagão ainda não foi liberado.

### Mensagens comuns

- "Obra não encontrada": você não tem acesso a esta obra ou o endereço está errado; use "Voltar".
- "Não foi possível carregar os dados.": confira a conexão e use "Tentar de novo".
- "Seu perfil permite apenas consulta.": o perfil Consulta não grava nada; peça ao administrador um papel de planejador ou gestor.`,
  },
  {
    id: 'vagoes-atividades',
    title: 'Atividades do vagão: adicionar, editar, progresso, status e peso',
    summary: 'Campos de uma atividade, como lançar progresso e status, regras de datas e peso, justificativa para reduzir e origem.',
    keywords: [
      'adicionar atividade',
      'editar atividade',
      'atualizar atividade',
      'progresso',
      'percentual',
      'status da atividade',
      'concluída',
      'em andamento',
      'peso',
      'obrigatória',
      'local da atividade',
      'responsável',
      'justificativa',
      'reduzir progresso',
      'origem',
    ],
    screen: 'vagoes',
    body: `## Atividades do período

A tabela "Atividades do período" lista cada atividade do vagão. Colunas: "Atividade / local" (nome, local e se é "Obrigatória" ou "Opcional"), "Responsável", "Previsão" (início e término previstos), "Progresso", "Status" ("Não iniciada", "Em andamento" ou "Concluída"), "Peso / origem" e, para quem pode agir, "Ações" com o link "Editar".

A origem diz de onde a atividade veio: **Manual** (criada nesta tela), **Prevision** (importada em Integrações), **Plano de longo prazo** (gerada pelo botão "Gerar vagões" do Planejador da aba 1.1) ou **Demonstração**. Atividades do plano de longo prazo são refeitas a cada "Gerar vagões", mas vagões já liberados não mudam.

### Adicionar atividade

O botão "Adicionar atividade" (planejador, gestor e admin) abre um formulário com:

- "Atividade": nome.
- "Local da atividade": um dos locais cadastrados em "Cadastrar local", na lista de vagões. Se o local não existe, cadastre-o antes.
- "Responsável": pessoa com acesso à obra.
- "Início previsto" e "Término previsto": precisam caber dentro do período do vagão; o formulário já limita o calendário a essas datas ("A previsão da atividade deve estar dentro do período do vagão.").
- "Peso no progresso": número positivo, padrão 1. É quanto a atividade conta no progresso ponderado do vagão.
- "Obrigatória para terminalidade": marcada por padrão. Só as obrigatórias precisam chegar a 100% para o vagão virar terminal; as opcionais contam no progresso, mas não travam a terminalidade.
- "Justificativa": só é obrigatória quando o vagão já é terminal (veja abaixo).

A atividade nasce com 0% e "Não iniciada".

### Editar: progresso e status

"Editar" abre "Atualizar atividade" com todos os campos acima mais "Progresso (%)" (0 a 100) e "Status". Regras:

- **Avançar o progresso, concluir ou tirar de "Não iniciada" exige o vagão liberado** ("Libere o vagão antes de registrar execução.") **e sem restrição aberta que bloqueie a execução** ("Resolva a restrição de execução antes de avançar.").
- "Concluída" exige 100% ("Atividade concluída exige progresso de 100%."); "Não iniciada" exige 0% ("Atividade não iniciada deve ter progresso zero.").
- **Reduzir o progresso ou desfazer uma conclusão pede "Justificativa"**; sem ela, a gravação é recusada. A justificativa fica no painel "Histórico" do vagão, junto do evento "Atividade atualizada".
- Em **vagão terminal**, qualquer alteração de atividade reabre a terminalidade: só gestor ou admin pode, com justificativa ("Somente gestor ou admin pode reabrir um vagão terminal.").
- O primeiro avanço registra o início real do vagão, que passa a "Em produção".

### Atividades fatiadas

Uma atividade importada do Prevision que atravessa mais de um vagão entra em fatias ("parte 2 de 3 · 35%"), cada uma em seu vagão, com peso proporcional aos dias. Ao mudar o peso de uma fatia, a diferença é descontada da fatia seguinte, para as partes continuarem somando o peso original; se o ajuste zerasse a seguinte, a tela avisa "Esse ajuste zeraria o peso da fatia seguinte. Reduza menos."

### Progresso ponderado

O cartão "Progresso ponderado" do vagão é a média do progresso das atividades, ponderada pelo peso de cada uma.

### Perguntas frequentes

- **Não consigo mudar o progresso.** Verifique se o vagão foi liberado e se não há restrição com "Bloqueia execução" aberta nele. Se o vagão já é terminal, só gestor ou admin altera, com justificativa.
- **Quero mudar o local de uma atividade.** Use "Editar" e troque "Local da atividade". Não existe local do vagão: ele é sempre da atividade.
- **Posso apagar uma atividade?** Não há exclusão de atividade nesta tela. Se ela não deve contar, desmarque "Obrigatória para terminalidade" ou ajuste o peso.`,
  },
  {
    id: 'vagoes-terminalidade-pendencias-restricoes',
    title: 'Critérios de terminalidade, pendências e restrições do vagão',
    summary: 'Como cadastrar e confirmar critérios, registrar e resolver pendências e restrições, e o que cada uma bloqueia.',
    keywords: [
      'critério de terminalidade',
      'confirmar critério',
      'reabrir critério',
      'pendência',
      'registrar pendência',
      'bloqueia terminalidade',
      'restrição',
      'bloqueia execução',
      'registrar resolução',
      'resolver pendência',
      'resolver restrição',
      'vencida',
      'prazo',
      'atividade vinculada',
      'conferência local',
    ],
    screen: 'vagoes',
    body: `## Terminalidade

O painel "Terminalidade" resume "X de Y atividades obrigatórias concluídas · X de Y critérios obrigatórios atendidos" e lista os critérios cadastrados. Embaixo, diz "Este vagão atende às condições de terminalidade." ou "Este vagão ainda não atende a todas as condições de terminalidade."

### Critério de terminalidade

Um critério é uma **condição de aceite ligada a uma atividade** deste vagão. O botão "Critério de terminalidade" (planejador, gestor e admin) pede "Atividade", "Critério de aceite" e a caixa "Obrigatório" (marcada por padrão). Critérios obrigatórios precisam ser confirmados para o vagão virar terminal; os opcionais ficam só como registro.

Cada critério aparece como "Aguardando" ou "Atendido", com a atividade e se é "Obrigatório" ou "Opcional":

- **"Confirmar critério"** registra quem confirmou e quando ("Confirmado por ... em ..."). Só funciona com o vagão liberado e sem restrição de execução aberta, como qualquer registro de execução.
- **"Reabrir critério"** desfaz a confirmação. Se o vagão é terminal, isso tira a terminalidade: só gestor ou admin pode, e a "Justificativa" é obrigatória.

Toda atividade importada do Prevision nasce com um critério obrigatório "Conferência local da atividade importada", não atendido, mesmo quando o progresso externo é 100%: a conclusão no Prevision não vale como aceite local.

### Pendências

Pendência é um **item em aberto do período**, ligado a uma atividade ou ao vagão todo. O botão "Pendência" pede "Pendência" (descrição), "Atividade vinculada" ("Todo o vagão" ou uma atividade), "Responsável", "Prazo" e a caixa "Bloqueia terminalidade" (marcada por padrão).

- Enquanto houver pendência aberta com "Bloqueia terminalidade", o vagão não vira terminal. Sem a marca, ela é só um registro.
- O painel "Pendências deste vagão" mostra responsável, prazo, "Aberta" ou "Resolvida", "Vencida" (aberta com prazo passado) e "Bloqueia terminalidade".
- É pela pendência que o vagão seguinte pode ser liberado de forma excepcional: as pendências abertas dos vagões anteriores são aceitas na liberação e viram dívidas de terminalidade.
- **"Registrar resolução"** pergunta "Como foi resolvido?" e encerra a pendência. Se ela tinha virado dívida, a dívida também se encerra, sem apagar o registro de origem. Uma pendência já resolvida não pode ser resolvida de novo ("Registro já resolvido.").

### Restrições

Restrição é um **impedimento** com responsável e prazo. O botão "Restrição" pede "Restrição" (descrição), "Atividade vinculada", "Responsável", "Prazo" e duas caixas, ambas marcadas por padrão: "Bloqueia terminalidade" e "Bloqueia execução".

- Com "Bloqueia execução" aberta, o progresso das atividades alcançadas não avança e os critérios não podem ser confirmados; o status do vagão passa a "Com restrição".
- Restrição aberta que bloqueie execução ou terminalidade em um vagão anterior impede liberar os vagões seguintes, **mesmo de forma excepcional** ("Resolva as restrições impeditivas dos antecessores."). Diferente da pendência, ela não é contornada e nunca vira dívida.
- **"Registrar resolução"** encerra a restrição e solta o que ela bloqueava. A restrição do vagão é diferente do card do Quadro de Restrições (aba 1.4): o card não trava vagão nenhum, e é a restrição registrada aqui que bloqueia a execução, a terminalidade e a liberação.

### Em vagão terminal

Incluir atividade, critério, pendência ou restrição num vagão já terminal **reabre a terminalidade**: só gestor ou admin pode, e o campo "Justificativa" passa a ser obrigatório. A reabertura fica registrada no "Histórico" como "Terminalidade reaberta", as liberações já feitas são preservadas e os vagões seguintes passam a mostrar um alerta (veja a seção sobre liberação).

### Mensagens comuns

- "Atividade não pertence ao vagão.": a atividade escolhida é de outro vagão.
- "Responsável deve pertencer à obra.": escolha alguém com acesso à obra.
- "Descrição é obrigatório.": preencha o texto da pendência ou da restrição.`,
  },
  {
    id: 'vagoes-liberacao',
    title: 'Liberar o vagão: inicial, normal e excepcional; reabertura de terminalidade',
    summary: 'Como liberar um vagão, quando cada tipo se aplica, o que a liberação excepcional exige e cria, e o que muda ao reabrir.',
    keywords: [
      'liberar vagão',
      'liberação',
      'liberação inicial',
      'liberação normal',
      'liberação excepcional',
      'registrar liberação',
      'justificativa',
      'prazo de regularização',
      'pendência aceita',
      'reabrir terminalidade',
      'terminalidade reaberta',
      'editar período',
      'vagão já liberado',
      'aguardando liberação',
      'histórico',
    ],
    screen: 'vagoes',
    body: `## Liberação deste vagão

Antes da liberação, o painel "Liberação deste vagão" mostra "Aguardando liberação para iniciar a execução." e nenhum progresso ou critério pode ser registrado. Cada vagão recebe **uma só** liberação ("Vagão já liberado."), e ela não altera a terminalidade do vagão anterior.

### O tipo vem sozinho

O botão "Liberar vagão (inicial)", "Liberar vagão (normal)" ou "Liberar vagão (excepcional)" já diz o tipo, calculado pela situação dos vagões anteriores:

- **Inicial**: só para o primeiro vagão da sequência, que não tem anterior.
- **Normal**: quando o vagão anterior é terminal e não há, em nenhum vagão anterior, pendência aberta, dívida aberta, restrição impeditiva ou condição não atendida.
- **Excepcional**: nos demais casos, quando o anterior não é terminal ou deixou pendências em aberto.

Antes do botão, o painel mostra a avaliação: "Restrições impeditivas: ...", "Condições ainda sem pendência registrada: ..." e a lista "Pendência a aceitar: ...".

### Liberação inicial e normal

Qualquer planejador, gestor ou admin registra. O formulário só avisa "A liberação será registrada em seu nome."; confirme em "Registrar liberação". O painel passa a mostrar o tipo e "Autorizada por ... em ...".

### Liberação excepcional (gestor ou admin)

Aceita pendências dos vagões anteriores para a produção não parar. Exige:

- Gestor ou admin ("Somente gestor ou admin pode liberar excepcionalmente.").
- "Justificativa da liberação excepcional", obrigatória.
- "Responsável" pela regularização.
- "Prazo futuro de regularização": uma data depois de hoje ("O prazo de regularização deve ser futuro.").
- **Nenhuma restrição impeditiva aberta nos vagões anteriores**: restrição que bloqueie execução ou terminalidade precisa ser resolvida antes ("Resolva as restrições impeditivas dos antecessores.").
- **Uma pendência registrada para cada condição não atendida** dos vagões anteriores: atividade obrigatória incompleta, critério obrigatório não confirmado ou vagão anterior sem atividade obrigatória. Se faltar, a mensagem lista o que está descoberto ("Registre pendências para todas as condições não atendidas: ...").
- Se não há nenhuma pendência a aceitar, o sistema recusa e manda usar a normal ("Sem pendências: utilize a liberação normal.").

Ao salvar, a autorização e as **dívidas de terminalidade** são criadas juntas: cada pendência aceita vira uma dívida com o responsável e o prazo informados. Uma pendência que já era dívida não vira dívida de novo: a nova liberação só registra o reconhecimento e preserva o prazo original.

### Editar período

"Editar período" (campos "Marco inicial", "Marco final" e "Responsável") existe só enquanto o vagão não foi liberado; depois, o botão some ("Só é possível replanejar vagões ainda não liberados."). O novo período precisa conter todas as atividades ("O novo período deve conter todas as atividades.") e não pode sobrepor o vagão anterior nem o seguinte ("O período não pode sobrepor seus vizinhos.").

### Reabertura de terminalidade

Um vagão terminal deixa de ser terminal quando alguém reabre um critério, reduz uma atividade obrigatória ou inclui atividade, critério, pendência ou restrição. Isso exige gestor ou admin e justificativa. A reabertura:

- fica no "Histórico" como "Terminalidade reaberta", com a justificativa;
- **preserva as liberações** já concedidas aos vagões seguintes;
- faz os vagões seguintes mostrarem o alerta "Terminalidade reaberta em período anterior: Vagão NN. Reavalie a liberação e registre as novas pendências." enquanto o anterior não voltar a ser terminal.

### Histórico

O painel "Histórico" lista o que foi registrado no vagão e nas suas atividades, do mais recente ao mais antigo: vagão, atividades, critérios, pendências, restrições, liberações, reaberturas, importações do Prevision e geração pelo plano de longo prazo, com autor, data e hora e, quando houver, "Justificativa:" ou "Resolução:". Se não carregar, use "Tentar de novo".`,
  },
  {
    id: 'vagoes-lista-de-pendencia',
    title: 'Quadro de Restrições (aba 1.4): quadro de cards com prazo, responsável, conversa e checklists',
    summary:
      'Quadro de Restrições, aba 1.4 (antes "Lista de pendência", aba 2): colunas, prazo em dias úteis, sinais de cor, conversa com @, checklists, criar card e quem vê.',
    keywords: [
      'quadro de restrições',
      'quadro de restricoes',
      'restrições',
      'aba 1.4',
      '1.4',
      'aba 2',
      'lista de pendência',
      'lista de pendencias',
      'quadro de pendências',
      'kanban',
      'card',
      'nova pendência',
      'criar pendência',
      'a fazer',
      'fazendo',
      'pausado',
      'cancelado',
      'começar até',
      'tempo de execução',
      'checklist',
      'marcar com @',
      'menção',
      'motivo da pausa',
      'excluir card',
      'restrições antigas',
    ],
    screen: 'restricoes',
    body: `## Para que serve

O "Quadro de Restrições" é a **aba 1.4**, no grupo "1 · Prazo" do menu da obra, com item próprio. Até 12/11/2026 ele se chamava "Lista de pendência" e era a segunda visão da antiga aba 2, "Planejamento de vagão e lista de pendência"; hoje é uma tela separada do Planejamento de vagão, e o seletor entre os dois deixou de existir. O endereço é /obras/{obraId}/restricoes; o antigo (/obras/{obraId}/vagoes?visao=pendencias) redireciona para ele, e "?card=<id>" continua abrindo o card, então os links dos e-mails antigos seguem funcionando.

É um quadro de cards (Kanban) com tudo o que precisa ser resolvido para a obra andar: cada card (ou pendência) tem título, etiqueta (MAT, EQP, MO, SST ou Método), responsável, data de entrega, tempo de execução, conversa e checklists; o card MAT ou EQP ligado a um serviço da Linha de Balanço tem também o pacote de compra (desde 09/12/2026). Ele substitui, desde 10/11/2026, o antigo "Módulo de restrições" do longo prazo.

O card **não trava vagão**. Ele é acompanhamento e cobrança. O que bloqueia a execução, a terminalidade e a liberação de um vagão continua sendo a **restrição** e a **pendência do vagão**, registradas no detalhe do vagão (veja "Critérios de terminalidade, pendências e restrições do vagão"). São coisas diferentes, apesar do nome parecido: o card do Quadro de Restrições não é a restrição do vagão.

## As cinco colunas

"A fazer", "Fazendo", "Pausado", "Concluído" e "Cancelado", nessa ordem. O card muda de coluna e de posição dentro dela.

- **Pausar e cancelar pedem o motivo**, que fica escrito no card enquanto ele estiver nessas colunas.
- **Pausado continua contando prazo**: a pausa não para o relógio.
- **Concluir com item de checklist ainda aberto** pede confirmação antes.

**Cada coluna rola os próprios cards**. Desde 10/12/2026 o quadro tem a altura da tela abaixo da barra de cima: rolada a página até ele (passando cabeçalho, filtros e contadores), as colunas vão até a base; saiu também o vazio em branco embaixo dele. No celular a página inteira rola.

## Prazo em dias úteis

Todo prazo do quadro conta só de segunda a sexta, sem feriados.

- **Entrega**: a data em que a pendência precisa estar resolvida.
- **Tempo de execução** (o "lead time" do formulário): quantos dias úteis a pendência leva para ser resolvida.
- **"Começar até"** = a entrega menos o tempo de execução, em dias úteis. É a última data para começar sem atrasar a entrega.

O sinal de cor do card resume a situação:

- **Vermelho**: a entrega já passou e o card não foi concluído, ou o "começar até" já passou e o card ainda está em "A fazer".
- **Amarelo**: o card está em "A fazer" e precisa começar nos próximos 5 dias úteis.
- **Verde**: dentro do prazo.

Cards em "Concluído" e "Cancelado" não têm sinal de prazo.

## As três formas de criar um card

1. **"+ Nova pendência"**, no próprio quadro. Em "Ligar a" você escolhe "Tarefa do médio prazo" (o padrão desde 16/11/2026), "Serviço do longo prazo" ou "Sem ligação" (card avulso: título, data de término, tempo de execução e responsável). Nas duas primeiras você escolhe depois a tarefa ou o serviço numa lista (com busca pelo nome quando a lista é longa). O card nasce igual ao criado pelos botões abaixo: a entrega vem da tarefa ou do serviço e só o lead time é digitado. A lista de tarefas é a do cronograma vivo mais recente do médio prazo; tarefa-resumo aparece, mas não pode ser escolhida. A lista de serviços traz os que já têm bloco lançado na Linha de Balanço.
2. **Numa tarefa do médio prazo** (aba 1.2): selecione a tarefa e use "Criar pendência" na barra de ferramentas do cronograma, ou o mesmo botão no rodapé de "Informações da tarefa".
3. **Num serviço do longo prazo** (aba 1.1, visão "Linha de Balanço"): clique num bloco do serviço e use "Criar pendência" no rodapé da janela "Informações da tarefa".

Em todas as formas, e também pela Claudia, o card só é criado com a **etiqueta** escolhida: MAT, EQP, MO, SST ou Método (veja a seção "Etiqueta das restrições, pacote de compra no card e filtros"). Desde 09/12/2026 há uma quarta porta para o card de compra: o botão **"Criar card"** da aba Compras do Dashboard geral e da seção "Pacotes de compra" da janela "Informações da tarefa" (aba 1.1), que abre este formulário já preenchido com o título "Comprar: pacote · serviço", a etiqueta, o pacote, o serviço e o lead time (seções da tela "Compras").

Nos cards criados pelo médio ou pelo longo prazo você informa só o título, a etiqueta, o tempo de execução e o responsável. No card **MAT ou EQP ligado a um serviço da Linha de Balanço**, desde 09/12/2026, há ainda o campo **"Pacote de compra"**, obrigatório quando existe pacote cadastrado dessa etiqueta: o formulário sugere o pacote ligado ao serviço (ou os pacotes, quando há mais de um), e o **tempo de execução vem sugerido** pelo lead time da ligação, podendo ser trocado. Sem pacote cadastrado da etiqueta, o campo não aparece e o card nasce como antes. A **entrega é o dia útil anterior ao início** da tarefa (ou ao primeiro início do serviço na obra) e **acompanha a reprogramação**: se a tarefa ou o serviço mudar de data, a entrega do card muda junto, sem ninguém editar. Nesses cards a data não é digitada. Se a tarefa ou o serviço de origem for excluído, o card fica com a última data conhecida.

O formulário abre em "Tarefa do médio prazo" para a restrição nascer ligada ao cronograma; se a obra não tem tarefas no cronograma do mês, abre em "Serviço do longo prazo", e sem nenhum dos dois, em "Sem ligação". Qualquer pessoa com o quadro pode criar card avulso.

**Anotações da tarefa**: o card criado de uma tarefa do médio prazo sem descrição recebe as anotações da tarefa como descrição (cortadas em 4.000 caracteres). É uma cópia feita na criação: mudar a anotação depois não muda o card.

Cada card mostra a origem: "Médio prazo", "Longo prazo", "Avulsa (sem ligação)" ou "Restrição de vagão (antiga)". Os de origem **"Restrição de vagão (antiga)"** são as restrições de vagão do antigo quadro do longo prazo, copiadas para cá uma única vez em 10/11/2026; nenhum card novo nasce com essa origem, e o filtro "Origem" só a lista quando o quadro da obra tem algum. A entrega deles pode ser editada como a de um card avulso.

## Responsável

O responsável é escolhido entre as pessoas que têm a obra liberada. **Trocar o responsável** de um card (desde 16/11/2026) pede confirmação ("Passar a responsabilidade de X para Y?") antes de gravar; qualquer pessoa com o quadro pode trocar. O novo responsável recebe um e-mail.

## Conversa, menções e e-mail

Cada card tem uma conversa. Digite @ para marcar uma pessoa da obra: quem é marcado recebe um e-mail. O responsável também recebe um e-mail quando recebe o card (na criação ou quando o card passa para ele).

O **histórico de mudanças** aparece na própria conversa, como linhas do sistema: mudança de coluna, de responsável, de data e assim por diante, com quem fez e quando.

## Checklists

Um card pode ter várias checklists, cada uma com título e itens que se marcam como feitos. O card mostra quantos itens já foram marcados no total.

## Criar pela Claudia

Desde 24/11/2026 dá para pedir à Claudia, na conversa aberta em qualquer tela da obra (curto, médio ou longo prazo), que cadastre uma restrição: ela consulta o quadro antes, avisa se já existe card em aberto igual ou parecido (e não cria outro sem você confirmar que é outra restrição) e monta uma proposta com o botão "Aplicar". O card nasce em "A fazer", avulso ou ligado a uma tarefa do plano do mês ou a um serviço da Linha de Balanço, com o mesmo e-mail ao responsável. Desde 01/12/2026 ela também pede a **etiqueta**: escolhe pelo que você contou quando é evidente (compra de material é MAT, locação de grua é EQP, por exemplo) e, se não for, pergunta antes de propor; a etiqueta aparece no começo de cada linha da proposta ("[MAT] …"). Desde 09/12/2026, na restrição MAT ou EQP ligada a um serviço da Linha de Balanço, ela escolhe também o **pacote de compra**: usa o único pacote ligado ao serviço (e sugere o lead time dele) ou, quando há vários ou nenhum ligado, pergunta qual, entre os cadastrados; a linha da proposta mostra o pacote. Ela só cria: mover, editar, comentar e concluir continuam aqui no quadro.

## Quem pode excluir

Só quem criou o card ou um administrador exclui. Para tirar um card do caminho sem apagar a história, use "Cancelado", com o motivo.

## Quem vê

Desde 12/11/2026 o Quadro de Restrições é um **módulo próprio**, liberado por pessoa pelo administrador (Configurações → Usuários → Módulos, coluna "Quadro de Restrições"); antes vinha junto com o módulo "Vagões". Quem tinha "Vagões" nessa data ganhou o quadro (migração 0049); usuário novo começa sem. Administradores e quem desenvolve o sistema veem sem liberação. Sem o módulo, o item 1.4 não aparece no menu e o endereço leva ao Dashboard da obra. Os botões "Criar pendência" do médio e do longo prazo só aparecem para quem tem o Quadro de Restrições liberado.`,
  },
  {
    id: 'restricoes-etiqueta-filtro',
    title: 'Etiqueta das restrições (MAT, EQP, MO, SST, Método), pacote de compra no card e filtros por etiqueta e pacote',
    summary:
      'Quadro de Restrições (1.4): etiqueta obrigatória (MAT, EQP, MO, SST, Método), chip e troca no card, campo "Pacote de compra" no MAT/EQP da LOB e filtro Pacote.',
    keywords: [
      'etiqueta',
      'etiquetas',
      'etiqueta da restrição',
      'etiqueta obrigatória',
      'sem etiqueta',
      'filtro por etiqueta',
      'filtrar por etiqueta',
      'trocar a etiqueta',
      'tipo de restrição',
      'restrição de material',
      'restrição de equipamento',
      'restrição de mão de obra',
      'restrição de segurança',
      'restrição de método',
      'mat',
      'eqp',
      'método',
      'pacote de compra no card',
      'filtro por pacote',
      'chip do pacote',
      'lead time sugerido',
    ],
    screen: 'restricoes',
    body: `## Etiqueta: o tipo da restrição (desde 01/12/2026)

Toda restrição do "Quadro de Restrições" (aba 1.4) tem **uma etiqueta**, obrigatória, que diz de que tipo ela é:

- **MAT** — material: compra, entrega, especificação, amostra de material.
- **EQP** — equipamento comprado ou locado: grua, cremalheira, elevador de obra, plataforma, betoneira, andaime (desde 09/12/2026; antes, equipamento contava como MAT, e os cards antigos de equipamento continuam MAT até alguém trocar).
- **MO** — mão de obra: contratação, equipe, empreiteiro, efetivo.
- **SST** — segurança do trabalho: liberação de segurança, EPC, treinamento, NR, documentação de SST.
- **Método** — método ou processo: projeto, definição técnica ou do cliente, sequência, procedimento, liberação de frente.

MAT e EQP são as duas etiquetas **de compra**: são elas que a central de compras (aba Compras do Dashboard geral) acompanha, e são as únicas que levam pacote de compra.

## Ao criar

A etiqueta é escolhida num dos cinco botões (MAT, EQP, MO, SST, Método) em todo lugar onde se cria uma restrição: o formulário **"+ Nova pendência"** do quadro e os botões **"Criar pendência"** do médio prazo (aba 1.2), **"Criar pendência"** da janela da tarefa da Linha de Balanço e do Gantt de legalização (aba 1.1) e, desde 09/12/2026, **"Criar card"** da aba Compras e da janela da tarefa, que já vem com a etiqueta do pacote. Nos demais, nenhuma vem marcada: sem escolher, o card não é criado. A Claudia também pede a etiqueta quando cadastra restrições pelo chat; se o relato não deixar claro o tipo, ela pergunta.

## Pacote de compra no card (desde 09/12/2026)

No card **MAT ou EQP** cuja origem é um **serviço da Linha de Balanço** ("Serviço do longo prazo" no "Ligar a", o botão da aba 1.1 ou o "Criar card" da central de compras), o formulário tem o campo **"Pacote de compra"**, com os pacotes **ativos** daquela etiqueta cadastrados em Configurações → Pacotes de compra. Ele é **obrigatório** quando existe pacote cadastrado da etiqueta; quando não existe nenhum, não aparece. O formulário já sugere o pacote ligado ao serviço (ou lista os pacotes, quando o serviço tem mais de um) e preenche o **tempo de execução** com o lead time da ligação (**lead time sugerido**), que pode ser trocado antes de gravar. Card avulso ou ligado a tarefa do médio prazo não tem pacote, mesmo sendo MAT ou EQP; e trocar a etiqueta de um card com pacote para MO, SST ou Método tira o pacote.

É por esse campo que a aba Compras reconhece o card da compra: card com o mesmo serviço e o mesmo pacote. Um card MAT antigo, sem pacote, casa com a compra quando é o único do serviço com a etiqueta; ao abri-lo, o campo pede a escolha.

## No card

A etiqueta aparece como um **chip** no card, com uma cor para cada tipo; passe o mouse para ver o nome por extenso. A cor diz o tipo, não a urgência: a urgência continua no sinal de prazo (vermelho, amarelo, verde). O card com pacote de compra mostra um segundo **chip com o nome do pacote**, ao lado da etiqueta.

No **card aberto** dá para **trocar** a etiqueta, clicando em outra, e trocar o pacote de compra. A troca fica no histórico da conversa ("mudou a etiqueta de MAT para Método", "mudou o pacote de compra de Concreto usinado para Aço CA-50"). **Não dá para tirar** a etiqueta: a restrição sempre tem uma.

## Filtros "Etiqueta" e "Pacote"

No topo do quadro, junto dos filtros "Responsável" e "Origem", o filtro **"Etiqueta"** tem um botão para MAT, EQP, MO, SST e Método, cada um com quantos cards daquela etiqueta passam pelos outros filtros.

- Clique para ligar e clique de novo para desligar. Dá para ligar **várias ao mesmo tempo** (MAT e MO, por exemplo): aparecem os cards de qualquer uma delas.
- Com nenhuma ligada, aparecem todas.
- "Limpar filtros" desliga as etiquetas junto com os outros filtros.

Desde 09/12/2026 há também o filtro **"Pacote"**, que só aparece quando o quadro da obra tem algum card com pacote de compra: escolha um pacote para ver só os cards dele (o filtro "Etiqueta" continua valendo junto). "Limpar filtros" também o desliga.

## Cards "Sem etiqueta"

Os cards criados **antes de 01/12/2026** não têm etiqueta: o chip deles diz **"Sem etiqueta"**, e o filtro ganha o botão "Sem etiqueta" enquanto houver algum card assim no quadro, para achá-los. Abra o card e escolha a etiqueta; a partir daí ele conta na etiqueta escolhida.`,
  },
  {
    id: 'dividas-tela',
    title: 'Dívidas de terminalidade: o que são, filtros e como resolver',
    summary: 'Tela Dívidas (Apoio): dívidas próprias e herdadas, filtros Abertas, Vencidas, Resolvidas e Todas, e Registrar resolução.',
    keywords: [
      'dívida',
      'dívidas de terminalidade',
      'dívida herdada',
      'dívida própria',
      'vencida',
      'abertas',
      'resolvidas',
      'registrar resolução',
      'resolver dívida',
      'prazo assumido',
      'liberação excepcional',
      'origem da dívida',
      'apoio',
    ],
    screen: 'dividas',
    body: `## Dívidas de terminalidade

A tela "Dívidas" fica no grupo Apoio, na lateral da obra. Ela reúne as **pendências aceitas numa liberação excepcional** e que continuam por resolver. A ideia: quando um vagão é liberado sem que o anterior seja terminal, as pendências abertas do anterior são aceitas e viram dívidas; a execução segue, mas cada pendência continua devida, com um responsável e um prazo assumidos na liberação.

A tela só aparece para quem tem o módulo "Dívidas" liberado (admin, desenvolvedores ou liberação em Configurações). O botão "Como funciona" ao lado da descrição abre a explicação "O que é uma dívida de terminalidade".

### Como uma dívida nasce e morre

- **Nasce** na liberação excepcional do vagão seguinte: cada "Pendência a aceitar" listada no painel de liberação vira uma dívida, com o "Responsável" e o "Prazo futuro de regularização" informados pelo gestor.
- **Não é duplicada**: se a mesma pendência já era dívida e um terceiro vagão é liberado excepcionalmente, a nova liberação só registra o reconhecimento; o prazo original é mantido.
- **Restrição impeditiva nunca vira dívida**: restrição aberta com "Bloqueia execução" ou "Bloqueia terminalidade" impede a liberação, mesmo excepcional, e precisa ser resolvida antes.
- **Morre** quando a pendência de origem é resolvida: a dívida passa a "Resolvida", sem apagar o registro de onde veio.

### Própria ou herdada

No detalhe do vagão, o painel "Dívidas de terminalidade" mostra as dívidas do próprio vagão e as dos vagões anteriores da mesma sequência. Cada uma diz "Dívida própria" (a pendência nasceu neste vagão) ou "Herdada de período anterior", a "Origem" (vagão da pendência), "Gerada na liberação de Vagão NN", o responsável, o prazo e a situação ("Aberta", "Aberta · Vencida" ou "Resolvida"). Sem dívidas, o painel diz "Nenhuma dívida deste vagão ou de seus antecessores."

### Filtros

Os botões de "Situação" trazem a contagem ao lado:

- **"Abertas"** (filtro inicial): dívidas por resolver, **incluindo as vencidas**.
- **"Vencidas"**: abertas cujo prazo assumido já passou.
- **"Resolvidas"**: encerradas.
- **"Todas"**: tudo.

Sem nada no filtro, a tela diz "Nenhuma dívida nesta situação."

### Cada cartão

O título é a descrição da pendência de origem; o selo diz "Aberta", "Vencida" ou "Resolvida". A linha "Origem: Vagão NN · gerada ao liberar Vagão MM" tem dois links: o primeiro abre o vagão onde a pendência surgiu; o segundo, o vagão cuja liberação excepcional a aceitou. Em seguida, o responsável e o "prazo assumido". Dívida resolvida mostra "Resolução: ..." com o texto registrado.

### Resolver a dívida

Em dívida aberta, o link **"Registrar resolução"** (planejador, gestor e admin; o perfil Consulta não vê o botão) pergunta "Como foi resolvido?" e grava. Isso resolve a pendência de origem, então ela aparece como "Resolvida" também no vagão em que foi registrada, e a dívida sai do filtro "Abertas".

### Perguntas frequentes

- **A dívida está vencida; o que acontece?** Nada trava automaticamente: "Vencida" é um sinal de atraso em relação ao prazo assumido. Resolva a pendência de origem ou acompanhe com o responsável.
- **Por que a dívida não aparece no painel de um vagão?** O painel do vagão mostra só as dívidas do próprio vagão e dos anteriores na mesma sequência. A tela Dívidas mostra todas da obra.
- **Posso alterar o prazo ou o responsável da dívida?** Não há edição de dívida: o prazo e o responsável são os assumidos na liberação. O que se faz é resolver a pendência.`,
  },
  {
    id: 'integracoes-prevision',
    title: 'Integrações: trazer o cronograma do Prevision para os vagões',
    summary: 'Tela Integrações (Apoio): vincular a obra ao projeto do Prevision, atualizar o cronograma e adicionar atividades aos vagões.',
    keywords: [
      'prevision',
      'integrações',
      'importar',
      'importação',
      'atualizar do prevision',
      'listar projetos',
      'vincular projeto',
      'responsável local',
      'disponíveis para vagão',
      'fora do período',
      'escolher por vagão',
      'adicionar fatias',
      'marcar todas',
      'cronograma salvo',
      'sincronizar',
    ],
    screen: 'importar',
    body: `## Integrações (Prevision)

A tela "Integrações" (grupo Apoio) traz o cronograma do Prevision para a obra. O cronograma fica **salvo no sistema** e o Prevision só é consultado ao clicar "Atualizar do Prevision": **não há sincronização automática nem escrita no Prevision**.

### Quem pode usar

A integração é liberada **por papel**: planejador, gestor e admin consultam o Prevision e adicionam atividades. O perfil Consulta vê o cronograma salvo, mas não tem os botões; ao consultar recebe "Seu perfil permite apenas consulta; a integração com o Prevision é para planejadores e gestores." A tela só aparece com o módulo "Integrações" liberado.

### Primeira vez

1. Em **"Responsável local"**, escolha quem responde pelas atividades importadas; sem ele, os botões de adicionar ficam desligados.
2. Enquanto a obra não tem projeto, aparece o quadro **"Vincular ao projeto do Prevision"**. Clique **"Listar projetos"**, escolha o projeto e clique **"Atualizar do Prevision"**.
3. O **vínculo** com o projeto fica gravado quando a primeira atividade entra num vagão. Depois disso, "Cronograma salvo" mostra "Projeto N" e importar de outro projeto é recusado ("A obra selecionada não corresponde ao vínculo com este projeto Prevision.").

"Cronograma salvo" mostra o projeto, quantas atividades foram salvas, quantas estão em vagões ou fora e a última atualização.

### "Atualizar do Prevision"

Busca o cronograma mais recente e pede confirmação, porque **apaga e recria os vagões futuros ainda não liberados** de cada sequência a partir do cronograma novo, em janelas do tamanho do takt:

- Vagões liberados nunca mudam; a cauda nova começa depois do último liberado (ou em "Início do primeiro vagão" das Configurações da obra).
- Atividades com progresso ou critério preenchido nos vagões refeitos são removidas; o aviso conta quantas.
- Sequências geradas pelo plano de longo prazo não são tocadas ("Os vagões desta sequência são gerados pelo plano de longo prazo; o Prevision não os altera.").
- Atividades com progresso, ou mais longas que o takt, não são encaixadas sozinhas: ficam em "Disponíveis para vagão".

Ao final, um aviso resume o resultado por sequência.

### As três abas

- **"Disponíveis para vagão (N)"**: atividades ainda fora de vagão. Cada atividade só entra num vagão cujo período a contenha inteira; a que atravessa vários é **dividida em fatias** proporcionais aos dias, somando 100% ("Vagão 03 · parte 1/2 · 60%"). O botão diz "Adicionar" ou "Adicionar N fatias".
- **"Fora do período dos vagões (N)"**: atividades que não cruzam nenhum vagão, em geral anteriores ao início do planejamento, com o desvio da linha de base em dias (vermelho atrasa, verde adianta) e o progresso.
- **"Escolher por vagão"**: escolha o "Vagão de destino"; a lista mostra só as atividades pendentes que **cabem inteiras** nele. Marque as caixas ou "Marcar todas (N)" e clique "Adicionar N atividades".

O campo "Buscar atividade ou local" filtra as três listas.

### O que a atividade importada recebe

Datas, local (criado na obra se não existir) e progresso vêm do Prevision. O responsável é o "Responsável local", o peso é 1 (ou a fração da fatia), a atividade nasce **obrigatória**, com origem "Prevision", e ganha um critério obrigatório **"Conferência local da atividade importada"**, não atendido mesmo com 100% no Prevision.

### Regras e mensagens

- **Duplicatas são recusadas**: "Atividade X já importada. Nenhuma alteração foi aplicada."
- **Atividade com progresso exige vagão liberado** e sem restrição de execução ("Libere o vagão antes de registrar execução.").
- "Selecione um vagão cujo período contenha integralmente as atividades.": a atividade não cabe no vagão escolhido.
- "Esta obra ainda não está vinculada a um projeto do Prevision.": vincule a obra antes de atualizar.`,
  },
];
