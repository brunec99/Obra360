import type { ManualSection } from './types';

/** Manual da aba 9, Checklist de equipamentos (11/11/2026; operador pelo QR, assinatura, fotos e cadastro só com admin em 12/11/2026;
 * checklists de cada QR em 16/11/2026; empresa do operador e preenchimento repetido no dia em 20/11/2026; campos da assinatura
 * renomeados para "responsável pelo preenchimento" em 16/12/2026). Escrito a partir do código da tela e dos
 * comandos; descreve só o que está implementado. */
export const sections: ManualSection[] = [
  {
    id: 'checklist-equipamentos',
    title: 'Checklist de equipamentos: modelos, equipamentos e inspeções',
    summary:
      'Aba 4.2 (antiga 9): inspeção diária, semanal e mensal; módulo por pessoa; operador pelo QR sem login, com assinatura e fotos; cadastro só com admin.',
    keywords: [
      'checklist',
      'checklist de equipamentos',
      'aba 9',
      'aba 4.2',
      '4.2',
      'sst',
      '4 · sst',
      'módulo checklist de equipamentos',
      'liberado por pessoa',
      'checklist sumiu do menu',
      'não vejo o checklist',
      'inspeção de equipamento',
      'betoneira',
      'serra circular',
      'diário',
      'semanal',
      'mensal',
      'não conformidade',
      'modelo de checklist',
      'cadastrar equipamento',
      'tst',
      'qr code',
      'qr do equipamento',
      'etiqueta',
      'operador',
      'assinatura',
      'foto do checklist',
      'sem login',
      'gerar novo link',
      'checklists do qr',
      'incluir checklist no qr',
      'tirar checklist do qr',
      'desativar checklist do equipamento',
      'vincular checklist',
      'empresa do operador',
      'responsável pelo preenchimento',
      'empresa do responsável',
      'empresa do colaborador',
      'empreiteira',
      'preencher de novo',
      'preenchimento duplicado',
      'mais de uma pessoa no dia',
      'registrar outra inspeção',
    ],
    screen: 'checklist',
    body: `## O que é a aba 4.2, Checklist de equipamentos

É a inspeção periódica dos equipamentos da obra. Fica no grupo **4 · SST** do menu, como aba 4.2, logo abaixo da **Vistoria de segurança** (aba 4.1). Até 12/11/2026 era a aba 9.

### Quem pode o quê

- Desde 12/11/2026 a aba é **liberada por pessoa**, como a Vistoria de segurança (aba 4.1): aparece para quem tem a obra liberada e o módulo "Checklist de equipamentos" numa das suas classes de usuário (desde 20/12/2026, Configurações → Classes de usuário). Antes era aberta a todos com a obra: quem já usava foi mantido (migração 0049) e usuário novo começa sem o módulo.
- Quem não tem o módulo não vê o item no menu e, pelo endereço, é levado ao Dashboard da obra (aba 0). Para ter acesso, peça a liberação a um administrador.
- Quem tem o módulo e a obra **consulta**.
- O **operador do equipamento** preenche pelo **QR colado na máquina**, sem login e sem conta (ver "Checklist pelo QR" abaixo). O link do QR não depende de módulo liberado.
- Quem é do tipo **TST** e os **administradores** registram, editam e excluem inspeções na tela, e veem o QR de cada equipamento. O TST é o mesmo da aba 4.1, marcado pelo administrador em Configurações → Usuários, e também precisa do módulo: ao marcar alguém como TST, o administrador dá também uma classe com os módulos "Segurança do trabalho" e "Checklist de equipamentos".
- **Só administradores** fazem o cadastro: criam e editam modelos, cadastram, renomeiam e desativam equipamentos, escolhem os checklists de cada QR e geram um novo link de QR (desde 12/11/2026, a pedido da equipe de SST, para não haver conflito nas informações). Para o TST, a mensagem é "Só administradores cadastram modelos e equipamentos e trocam o link do QR.".

### As três peças

- **Modelo:** a ficha. Tem nome ("Betoneira — diário"), **tipo de equipamento** ("Betoneira"), **periodicidade** (diário, semanal, mensal ou **liberação**, feita uma única vez) e a lista de itens a conferir (até 60). O modelo pode **pedir o nº do equipamento ou o pavimento** a quem preenche. A lista de modelos é **única para todas as obras**: alterar um modelo vale para todas.
- **Equipamento:** o que existe na obra ("Betoneira 01"), de um tipo. Ele recebe sozinho os modelos ativos do mesmo tipo (a comparação ignora acento e maiúsculas). Desde 16/11/2026 o administrador ajusta isso equipamento por equipamento em **Checklists do QR** (ver abaixo).
- **Inspeção:** um modelo preenchido num equipamento num dia. Cada item é **C** (conforme), **NC** (não conforme) ou **N/A** (não se aplica). O NC exige a descrição.

### Como usar

1. (Admin) Em **Modelos de checklist**, clique em **Novo checklist**, preencha nome, tipo e periodicidade e escreva os itens. "Colar vários itens de uma vez" aceita a lista da ficha em papel, um item por linha. As setas mudam a ordem.
2. (Admin) Em **Equipamentos da obra**, cadastre cada equipamento com a identificação e o tipo. Um tipo sem modelo aparece com o aviso "Nenhum checklist para o tipo".
3. No quadro, clique no checklist do equipamento: âmbar é **pendente** no período, verde é **feito**, vermelho é **feito com não conformidade sem tratativa**, azul é **não conformidade tratada pelo TST** e cinza é **não se aplica**. Responda os itens e clique em **Registrar inspeção**. "Marcar os demais como conforme" preenche o que ficou em branco. Na tela logada dá para anexar **até 4 fotos** e preencher **Responsável pelo preenchimento**, a **empresa** e a **assinatura** dele (opcionais ali; quem assina precisa ter o nome; até 16/12/2026 o campo era "Operador do equipamento").
4. Clicar num checklist já feito abre a inspeção mais recente para conferir ou corrigir. Se outra pessoa usou o equipamento, **Registrar outra inspeção**, no alto do formulário, abre uma inspeção nova do mesmo checklist (desde 20/11/2026).

### Checklists do QR: incluir e tirar checklists de um equipamento (16/11/2026)

- Na linha do equipamento, o administrador clica em **Checklists do QR**. Abre a lista dos modelos ativos, cada um com uma caixa de marcar: o que está marcado aparece para o operador ao ler o QR e no quadro da tela.
- **Do tipo do equipamento:** vêm marcados. Desmarcar tira o checklist só deste equipamento. Um modelo novo desse tipo entra sozinho em todos os equipamentos do tipo.
- **De outros tipos:** vêm desmarcados. Marcar inclui o checklist neste equipamento (por exemplo, um equipamento "GERAL" que junta checklists de vários tipos, ou o contrário: um QR por máquina com só o checklist dela).
- "Marcar todos" e "Desmarcar todos" valem para cada grupo; com mais de nove modelos aparece o campo **Procurar**. Clique em **Salvar**. Desmarcar tudo é permitido: o QR abre sem checklists.
- O **link e a etiqueta não mudam**: não é preciso imprimir de novo. As inspeções já feitas de um checklist tirado continuam no histórico e podem ser corrigidas; inspeção nova dele não entra, nem pelo QR nem pela tela, até ser marcado de novo.
- Modelo desativado some da lista e guarda a marcação que tinha neste equipamento; reativado, volta como estava.
- Só administradores veem o botão. Depende da migração 0052; sem ela, salvar responde "Aplique a migração 0052_checklist_equipment_models.sql".

### Nº do equipamento ou pavimento, liberação e aviso ao TST (17/11/2026)

O modelo pode pedir o nº do equipamento ou o pavimento a quem preenche, a periodicidade tem a opção Liberação (uma única vez) e a inspeção nova com item não conforme avisa o TST da obra por e-mail. Os detalhes estão na seção "Checklist de equipamentos: local, liberação e aviso ao TST".

### Checklist pelo QR (operador, sem login)

- Cada equipamento tem um **link secreto**. Na linha do equipamento, **QR do operador** mostra o QR, o endereço, **Copiar link** e **Imprimir etiqueta**; **Imprimir etiquetas com QR**, no alto do quadro, gera a folha com todos os equipamentos ativos da obra, para recortar e colar nas máquinas.
- O operador aponta a câmera do celular para a etiqueta. Abre uma tela só daquele equipamento, com os checklists dele: **pendente** tem o botão **Preencher**; **feito** mostra o dia, quem fez e a empresa, e tem o botão **Preencher de novo**.
- No formulário ele responde C / NC / N/A, pode tirar **até 4 fotos** e escrever uma observação, e precisa escrever o **nome completo** e a **empresa em que trabalha** (desde 20/11/2026) e **assinar com o dedo**. O nome e a empresa ficam guardados no celular para a próxima vez. Depois toca em **Enviar checklist**. Se houver item não conforme, o técnico de segurança da obra recebe um e-mail e a confirmação manda falar com ele antes de operar.
- Pelo link só se registra **o dia de hoje**. Desde 20/11/2026 o checklist já feito pode ser **preenchido de novo**, quantas vezes for preciso: o mesmo equipamento é usado por mais de uma pessoa no dia, e cada uma faz a sua inspeção (o cartão mostra quantas já foram feitas). Só a **liberação** segue única. Reenviar o mesmo preenchimento não grava outra inspeção; outro da mesma pessoa em menos de um minuto é recusado. O operador não edita nem apaga: corrigir é com TST ou admin, na tela logada.
- Quem tem o link vê apenas aquele equipamento, nada mais do sistema. Se o link vazar, o admin clica em **Gerar novo link**: a etiqueta antiga para de funcionar e é preciso imprimir a nova. Equipamento desativado também fecha o link.
- No histórico, a inspeção mostra o nome do operador com a empresa entre parênteses e a marca **pelo QR**; "Ver respostas" mostra a assinatura (com data e hora) e as fotos.
- O link precisa de internet no celular para abrir e enviar; o que já foi respondido fica guardado no aparelho (seção da tratativa, "Respostas guardadas no aparelho").

### Regras

- O período do diário é o dia; do semanal, a semana de segunda a domingo; do mensal, o mês. A liberação não tem período: é feita uma única vez.
- O mesmo modelo pode ser preenchido mais de uma vez por equipamento no mesmo dia (desde 20/11/2026), pelo QR e pela tela: cada inspeção fica no histórico com quem fez. O checklist do quadro continua contando como um só: fica feito com a primeira inspeção do período e vermelho se qualquer uma delas tiver não conformidade. A liberação é a exceção: uma única vez.
- Não se registra inspeção com data futura.
- A inspeção guarda os itens como estavam no dia: editar o modelo depois não muda o histórico.
- Modelo e equipamento não são excluídos, são **desativados** (saem do quadro, o histórico fica) e podem ser reativados.
- A tela carrega as inspeções dos últimos 120 dias (mais as liberações, de qualquer data) e lista as 30 mais recentes. "Últimas inspeções" e "Modelos de checklist" abrem **recolhidos** (desde 23/11/2026): clique no título para abrir. A tratativa do TST nas não conformidades e o "não se aplica" estão na seção "checklist-tratativa-nao-se-aplica".

### O que ainda não existe

Preenchimento sem internet, foto presa a um item específico e a abertura automática de um apontamento na aba 4.1 a partir de uma não conformidade.`,
  },
  {
    id: 'checklist-local-liberacao-aviso',
    title: 'Checklist de equipamentos: local, liberação e aviso ao TST',
    summary: 'Aba 4.2: nº do equipamento ou pavimento na inspeção, periodicidade Liberação e e-mail ao TST quando há item não conforme.',
    keywords: [
      'checklist',
      'aba 4.2',
      'número do equipamento',
      'nº do equipamento',
      'pavimento',
      'piso a piso',
      'local da inspeção',
      'preencher outro',
      'liberação',
      'liberação de equipamento',
      'uma única vez',
      'periodicidade',
      'pendente de liberação',
      'não conformidade',
      'item não conforme',
      'avisar o tst',
      'comunicar o tst',
      'e-mail do checklist',
      'técnico de segurança',
    ],
    screen: 'checklist',
    body: `## Checklist de equipamentos (aba 4.2): local, liberação e aviso ao TST (17/11/2026)

- **Nº do equipamento ou pavimento:** no modelo, o administrador marca **Pedir o nº do equipamento ou o pavimento a quem preenche**. Serve para o checklist que vale para vários lugares, como "Rede U (piso a piso)" num QR geral. Ao preencher, pela tela ou pelo QR, o campo **Nº do equipamento ou pavimento** fica obrigatório (até 60 caracteres).
- Com essa opção, o checklist pode ser preenchido **mais de uma vez no período, uma por local**: o 3º pavimento e o 4º pavimento na mesma semana, por exemplo. Desde 20/11/2026 o mesmo local também pode ser repetido (outra pessoa conferiu o mesmo lugar). No quadro, o checklist mostra os locais já feitos; para quem registra, clicar nele abre uma inspeção nova, e as feitas ficam em "Últimas inspeções". No QR, o botão é **Preencher de novo** e a tela lista os locais já feitos. Basta uma inspeção do período com não conformidade para o checklist ficar vermelho.
- **Liberação:** na **Periodicidade** do modelo há a opção **Liberação (sem prazo: quando houver)**. Desde 01/12/2026 ela não tem prazo nem cobrança e pode ser registrada de novo a cada situação (veja "Checklists de hoje, embargo e relatório em PDF"). De 17/11 a 01/12/2026 ela era única e ficava pendente até ser feita.
- **Aviso ao TST:** quando uma inspeção **nova** é registrada com algum item não conforme, pelo QR ou pela tela, os **TSTs que têm a obra** recebem um **e-mail** com o equipamento, o checklist, o local, quem preencheu (com a empresa), os itens não conformes com a descrição e o link da tela. Quem registrou a inspeção não recebe o próprio aviso. Editar uma inspeção antiga não envia outro e-mail. O e-mail sai pela fila do Takt Hub, em até cerca de 5 minutos. Se a obra não tiver ninguém marcado como TST, ninguém é avisado; por isso, no QR, a confirmação só diz "o técnico de segurança foi avisado por e-mail" quando o aviso saiu, e nos outros casos manda avisar o técnico pessoalmente.
- Depende da migração 0053; sem ela, o resto da aba segue normal e gravar um modelo com a opção de local ou com a periodicidade Liberação responde "Aplique a migração 0053_checklist_location_release.sql".`,
  },
  {
    id: 'checklist-tratativa-nao-se-aplica',
    title: 'Checklist de equipamentos: tratativa do TST, não se aplica, fotos e respostas guardadas no QR',
    summary:
      'Aba 4.2: tratativa do TST nos itens não conformes, "Não se aplica hoje", seções recolhidas, câmera e, no QR, respostas guardadas e reenvio.',
    keywords: [
      'tratativa',
      'tratar não conformidade',
      'justificativa da não conformidade',
      'liberar com justificativa',
      'não se aplica',
      'sem serviço no dia',
      'equipamento sem uso',
      'balancim',
      'tirar foto',
      'câmera',
      'galeria',
      'recolhido',
      'checklist',
      'respostas guardadas',
      'perdi as respostas do checklist',
      'começar do zero',
      'enviar de novo o checklist',
    ],
    screen: 'checklist',
    body: `## Checklist de equipamentos (aba 4.2): tratativa do TST, "não se aplica" e fotos (23/11/2026)

- **Tratativa:** numa inspeção com item não conforme, o TST (ou o administrador) abre **Últimas inspeções → Ver respostas e tratar**, ou clica no checklist vermelho do quadro, e escreve em **Tratativa do TST** o que foi feito ou combinado para cada item (por exemplo, "cobrada da empresa a entrega do manual, prazo dia 30"). **Salvar tratativa** grava com o nome de quem tratou e a hora. Com todos os itens tratados, o checklist sai do vermelho e fica azul, "tratada pelo TST": o equipamento segue liberado com a justificativa. O cartão do topo conta só as não conformidades **sem tratativa**. Apagar o texto e salvar tira a tratativa.
- **Não se aplica (baixa):** no dia em que o equipamento não é usado (sem serviço em balancim, por exemplo), o TST clica em **Não se aplica hoje** (ou "nesta semana", "por 30 dias" no mensal) no pendente, ou marca vários e usa **Dar baixa: não se aplica** (desde 01/12/2026), e escreve o motivo, que é opcional. O checklist sai da conta de pendentes e vai para **Baixa: não se aplica**. Vale só para aquele período; **Desfazer a baixa** devolve a pendente. Se alguém preencher mesmo assim (pelo QR ou pela tela), a inspeção vale mais que a marca. A liberação não tem essa opção.
- **Fotos no celular:** o formulário tem **Câmera** (abre a câmera na hora) e **Galeria**. No computador é um botão só, "Adicionar".

### Pelo QR: respostas guardadas no aparelho e envio repetido

- Quem preenche pelo QR **não perde o que já respondeu** se o celular recarregar a página, fechar a aba ou voltar da câmera: as respostas, as observações, o local, o nome, a empresa e, quando cabem, as fotos ficam guardados no próprio aparelho até o envio ser confirmado. Embaixo do botão de enviar a tela diz "Suas respostas ficam guardadas neste aparelho até o envio."
- Ao abrir o QR de novo **no mesmo dia e no mesmo aparelho**, a tela volta direto ao formulário, com o aviso **"Suas respostas voltaram como estavam. Confira, assine e envie."** A **assinatura nunca fica guardada**: é preciso assinar de novo. Se as fotos não couberam, o aviso acrescenta "As fotos não ficaram guardadas: tire de novo."
- **Voltar** não apaga: o cartão do checklist mostra "Preenchimento começado neste aparelho." e o botão vira **Continuar**. **Começar do zero** apaga o que estava guardado e abre o formulário em branco.
- O que fica guardado vale **só para o dia e só naquele aparelho**; no dia seguinte não volta. Em navegador que não deixa guardar (aba anônima, por exemplo), a tela avisa "Este aparelho não guarda as respostas: não feche a página antes de enviar."
- **Se o sinal cair na hora de enviar, pode enviar de novo sem medo**: o sistema reconhece que é o mesmo preenchimento e grava **uma inspeção só**, com **um aviso só** ao técnico de segurança, mesmo que o segundo envio saia minutos depois. Mudou alguma resposta, a observação, a empresa ou as fotos? Aí é outro preenchimento, e vale a regra de sempre: da mesma pessoa, em menos de um minuto, é recusado ("… acabou de ser enviado por …. Atualize a página.").
- As fotos tiradas pelo QR são reduzidas a um tamanho mais leve que o da tela logada e sobem mais rápido.

### Situações

Pendente (em "A fazer"), conforme, não conforme sem tratativa (vermelho), não conformidade tratada pelo TST (azul) e baixa "não se aplica".

### Quem pode

Escrever a tratativa e marcar "não se aplica" é de quem registra inspeção pela tela: técnicos de segurança (TST) e administradores. Os demais só leem. O operador, pelo QR, não marca "não se aplica" nem escreve tratativa.`,
  },
  {
    id: 'checklist-hoje-embargo-relatorio',
    title: 'Checklist de equipamentos: tela do dia, mensal de 30 dias, embargo e PDF',
    summary:
      'Aba 4.2 (01/12/2026): A fazer × Realizados, baixa em lote, mensal de 30 dias, liberação sem prazo, embargo na 3ª NC seguida e relatório em PDF.',
    keywords: [
      'checklists de hoje',
      'a fazer',
      'realizados',
      'dar baixa',
      'baixa em lote',
      'mensal vencido',
      '30 dias',
      'liberação sem prazo',
      'nova liberação',
      'embargo',
      'embargar equipamento',
      'terceira vez',
      'nc repetida',
      'reincidência',
      'engenheiro',
      'aviso de embargo',
      'relatório em pdf',
      'fiscalização',
      'checklist',
    ],
    screen: 'checklist',
    body: `## Checklist de equipamentos (aba 4.2): pedidos da equipe de SST de 01/12/2026

- **Checklists de hoje:** a seção principal da aba. À esquerda, **A fazer** (o que falta, com **Preencher**); à direita, **Realizados**, primeiro os feitos **hoje** e depois os que seguem **em dia** (semanal da semana, mensal dos últimos 30 dias), com a situação de cada um. Embaixo, recolhidas, **Baixa: não se aplica** e **Liberações**. Os equipamentos (QR, etiquetas e cadastro) ficam em **Equipamentos e QR**, recolhida. O histórico continua em **Últimas inspeções**.
- **Dar baixa:** quem registra inspeção (TST e admin) marca um ou vários pendentes (ou **Marcar todos**) e usa **Dar baixa: não se aplica**, com um motivo só (opcional). Vale hoje no diário, na semana no semanal e por 30 dias no mensal. Se um dos marcados não puder (já foi preenchido, por exemplo), nada é gravado e a mensagem diz qual.
- **Mensal:** vence quando a última inspeção passa de **30 dias** (feito em 01/11, vale até 01/12 e vence em 02/12), e não mais na virada do mês. O cartão é **Mensais vencidos**; o pendente diz "vencido desde dd/mm"; o feito diz "vale até dd/mm".
- **Liberação:** sem prazo e sem cobrança. Não fica pendente, não entra nos cartões, no Dashboard nem no resumo semanal. É registrada quando houver a situação (o equipamento chegou, voltou da manutenção, foi remontado), quantas vezes for preciso, pela tela (**Registrar liberação** / **Nova liberação**) ou pelo QR (**Preencher de novo**). Liberação com não conformidade sem tratativa ainda conta como não conformidade.
- **Embargo:** quando o mesmo item sai **não conforme em 3 inspeções seguidas** do mesmo equipamento e checklist (e do mesmo local, quando o modelo pede), o sistema manda um **e-mail de embargo** aos **TSTs da obra** e aos **engenheiros da obra**: quem tem a obra e a marca **Aviso de embargo**, dada pessoa a pessoa pelo administrador em Configurações → Usuários (visão "Classes"). O e-mail lista o item, as 3 inspeções (data, operador, descrição e tratativa) e pede a correção com o equipamento embargado; todos recebem e veem a lista de quem recebeu. A tratativa não interrompe a sequência; uma inspeção com o item conforme ou não aplicável, sim. A marca "não se aplica" não conta. Só a 3ª seguida dispara o e-mail (a 4ª não repete). Em **Realizados**, o checklist mostra **Embargo** até uma inspeção sem essa não conformidade. Sem ninguém marcado como engenheiro, o e-mail vai só aos TSTs.
- **Pelo dashboard (09/12/2026, pedido da equipe de SST):** no Dashboard geral e na aba 0, o vermelho do quadro 4.2 (a barra e "N vencidos") abre esta aba em Checklists de hoje, e o nome de um checklist vencido abre direto o formulário de preenchimento dele. O endereço é /obras/{obraId}/checklist?preencher=<equipamento>&checklist=<modelo>. Se o checklist já foi feito hoje, se a pessoa está em modo de consulta ou se ele não existe mais, a tela avisa e fica em Checklists de hoje.
- **Relatório em PDF:** botão **Relatório em PDF** em "Checklists de hoje". Escolha o período (atalhos Este mês, Mês passado, Últimos 30 dias), o equipamento, o checklist, se quer só as inspeções com não conformidade e se inclui as fotos. Abre uma folha A4 com cada inspeção: itens e respostas, descrição das não conformidades, tratativa do TST com quem tratou e quando, observação, fotos e a assinatura do responsável pelo preenchimento. Use "Salvar como PDF" na impressão do navegador. Serve para apresentar à fiscalização.`,
  },
];
