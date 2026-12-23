import type { ManualSection } from './types';

/** Manual das telas de acesso e configuração (29/10/2026): entrar e sair, perfis e módulos, lista de
 * obras, Configurações do administrador, Configurações da obra e a navegação geral do sistema. Escrito a
 * partir do código das telas; quando o tour ou a documentação divergiam, valeu o código. Desde 20/12/2026 os
 * módulos vêm das classes de usuário (seção `configuracoes-classes-usuario`; regras em `src/application/user-classes.ts`). */
export const sections: ManualSection[] = [
  {
    id: 'acesso-entrar-sair',
    title: 'Entrar e sair do sistema',
    summary:
      'Como entrar pelo Portal Inteligência (login único da ATR, a única entrada desde 01/12/2026), o que é preciso ter, por que a lista de obras vem vazia e como sair.',
    keywords: [
      'entrar',
      'login',
      'logar',
      'acessar',
      'senha',
      'portal',
      'portal inteligência',
      'inteligencia',
      'entrar pelo portal',
      'login único',
      'continuar com o google',
      'conta google',
      'sair',
      'logout',
      'trocar de conta',
      'sessão expirada',
      'primeiro acesso',
      'não vejo nenhuma obra',
      'cadastro',
    ],
    screen: 'geral',
    body: `## Entrar no Obra 360

Desde 01/12/2026 o Obra 360 só abre pelo **Portal Inteligência** (https://inteligencia.atrincorporadora.com.br), o login único dos sistemas da ATR. O Obra 360 não tem mais tela de login, botão "Continuar com o Google" nem senha própria: quem confere quem você é (conta, senha ou Google, segundo fator, troca de senha) é o Portal.

### O que você precisa

- **Ter o Obra 360 liberado para você no Portal.** Quem libera é o administrador do Portal; quem ainda não tem acesso pede pelo próprio Portal, e o administrador aprova lá, em Solicitações.
- **Ter obras liberadas no Obra 360.** O Portal só deixa você entrar; o que você vê lá dentro (papel, obras e a classe de usuário, que diz quais módulos você abre) é decidido pelo administrador do Obra 360, em Configurações.

### Passo a passo

1. Entre no Portal Inteligência.
2. Clique no cartão do **Obra 360** (em Engenharia).
3. Aparece por um instante "Entrando no Obra 360 pelo Portal Inteligência…" e o sistema abre na lista de obras.

Quem abre o endereço do Obra 360 direto, sem sessão, é levado ao Portal. Depois de entrar lá e clicar no Obra 360, volta para a página que tinha tentado abrir (um link de e-mail, por exemplo, ou o "Entrar de novo" das telas de campo), se fizer isso em até 15 minutos. A sessão fica guardada no navegador; quando expira, o mesmo caminho leva ao Portal e de volta à página em que você estava.

- **O link do Portal vale por poucos minutos e uma vez só.** Não adianta guardar nem repassar o endereço: se ele expirar ou já tiver sido usado, volte ao Portal e abra o Obra 360 de novo.
- **Se o navegador já está com outra conta no Obra 360**, a entrada pelo Portal não troca a conta sozinha: saia do sistema ("Sair do sistema") e entre de novo pelo Portal.

### No primeiro acesso a lista de obras vem vazia

Entrar e ver obras são coisas separadas. Quem o Portal libera e ainda não tinha cadastro no Obra 360 entra como **Consulta, sem nenhuma obra e sem classe de usuário** (portanto, sem módulo), e aparece para os administradores em Configurações, no painel "Aguardando liberação". Até um administrador liberar, a tela "Obras" mostra "Você ainda não tem acesso a nenhuma obra. Peça a um administrador para liberar em Configurações." Isso não é erro: fale com quem administra o Obra 360 e diga quais obras precisa ver e o que faz nelas (é isso que decide a sua classe).

### Sair ou trocar de conta

Na lateral (ou no menu do celular), embaixo, há um cartão com suas iniciais, seu nome e seu papel. O botão **"Sair do sistema"** (ícone de porta) encerra a sessão do Obra 360 só neste navegador e volta ao Portal Inteligência; a sessão do Portal e dos outros sistemas continua aberta.

Para entrar com outra conta: saia do Obra 360, saia também do Portal e entre no Portal com a outra conta.

### Perguntas frequentes

- **Esqueci a senha.** Não existe senha do Obra 360. A senha é a do Portal Inteligência (ou a da conta Google, se você entra no Portal com o Google): use a troca de senha do Portal ou fale com o administrador dele.
- **O Portal não mostra o cartão do Obra 360.** O sistema não foi liberado para você no Portal: peça pelo próprio Portal.
- **Posso dar acesso a um fornecedor ou cliente com e-mail de fora?** Só se o administrador do Portal liberar a pessoa lá. Dentro do Obra 360 ela vê só as obras liberadas e os módulos da classe que um administrador der a ela.`,
  },
  {
    id: 'acesso-erros-pedido',
    title: 'Mensagens de erro na entrada e como pedir acesso',
    summary:
      'O que significa cada mensagem da página "Não foi possível entrar no Obra 360", as recusas dentro do sistema e como pedir acesso (pelo Portal, desde 01/12/2026).',
    keywords: [
      'não consigo entrar',
      'não consigo acessar',
      'erro no login',
      'erro ao entrar',
      'não foi possível entrar no obra 360',
      'solicitar acesso',
      'pedido de acesso',
      'pedir acesso',
      'aguardando liberação',
      'link do portal expirou',
      'link do portal já foi usado',
      'erro ao entrar pelo portal',
      'não tem acesso a esta obra',
      'permite apenas consulta',
      'módulo disponível apenas para desenvolvimento',
      'módulo não liberado para você',
    ],
    screen: 'geral',
    body: `## Quando a entrada dá errado

Se a entrada pelo Portal Inteligência falha, o Obra 360 mostra a página **"Não foi possível entrar no Obra 360"**, com o motivo e o botão **"Voltar ao Portal Inteligência"**.

| Mensagem | O que aconteceu | O que fazer |
| --- | --- | --- |
| **O link do Portal expirou ou não é válido. Volte ao Portal Inteligência e entre de novo.** | O link do Portal vale por poucos minutos. | Volte ao Portal e abra o Obra 360 outra vez. |
| **Este link do Portal já foi usado. Volte ao Portal Inteligência e entre de novo.** | Cada link serve uma vez só (endereço guardado, repassado ou recarregado). | Volte ao Portal e abra o Obra 360 outra vez. |
| **Link de acesso sem token. Volte ao Portal Inteligência e entre de novo.** | O endereço de entrada do Portal foi aberto incompleto. | Volte ao Portal e abra o Obra 360 por lá. |
| **Este navegador já está com outra conta no Obra 360. Saia dela e entre de novo pelo Portal.** | Há uma sessão aberta de outra pessoa neste navegador. | Abra o Obra 360, clique em "Sair do sistema" e entre de novo pelo Portal. |
| **Não foi possível confirmar a sua conta. Peça ajuda a um administrador do Obra 360.** | A conta existe, mas não tem origem comprovada (regra de segurança do Portal contra conta criada por terceiros). | Avise um administrador do Obra 360. |
| **Seu acesso ao Obra 360 não está liberado. Peça a liberação a um administrador do Obra 360.** | Caso raro: o Obra 360 não aceitou o seu perfil. | Avise um administrador do Obra 360. |
| **Não foi possível entrar pelo Portal agora. Tente de novo em instantes.** | Falha momentânea. | Tente de novo; se insistir, avise um administrador. |
| **A entrada pelo Portal ainda não está configurada neste endereço.** | Problema de configuração do sistema, não seu. | Avise um administrador. |

Dentro do sistema:

- **Sessão expirada. Entre de novo pelo Portal Inteligência.** Recarregue a página: o sistema leva ao Portal e, depois da entrada, de volta à mesma página.
- **Você não tem acesso a esta obra.** Peça a liberação a um administrador.
- **Seu perfil permite apenas consulta.** Você é "Consulta" e tentou alterar algo. Peça a mudança de papel a um administrador.
- **Módulo não liberado para você. Peça a liberação a um administrador.** O módulo (por exemplo, curto prazo ou terminalidade) não está em nenhuma das suas classes de usuário: peça a um administrador uma classe que o inclua (veja a seção de perfis e módulos). Até 08/11/2026 a mesma recusa dizia "Módulo disponível apenas para desenvolvimento."

## Como pedir acesso

O botão "Solicitar acesso" saiu em 01/12/2026, junto com a tela de login. Agora:

1. **Quem não tem o Obra 360 no Portal** pede pelo próprio Portal Inteligência; o administrador do Portal aprova em Solicitações.
2. **Quem já entra mas não vê obras** fala com um administrador do Obra 360 e diz quais obras precisa e o que faz nelas, para ele dar a classe de usuário certa. A pessoa já aparece para ele em Configurações, no painel "Aguardando liberação".

O sistema não manda aviso por e-mail ao administrador do Obra 360: se tiver pressa, avise por outro canal.`,
  },
  {
    id: 'acesso-perfis-modulos',
    title: 'Perfis, permissões e módulos liberados pela classe',
    summary: 'O que cada papel (Consulta, TST, Planejador, Gestor, Admin) pode fazer e quais módulos dependem da classe de usuário.',
    keywords: [
      'permissão',
      'permissões',
      'papel',
      'consulta',
      'planejador',
      'gestor',
      'admin',
      'administrador',
      'quem pode',
      'não consigo editar',
      'módulo',
      'módulos liberados',
      'liberar módulo',
      'só vejo o curto prazo',
      'aba não aparece',
      'aba sumiu',
      'tst',
      'segurança do trabalho',
      'vistoria de segurança',
      'checklist de equipamentos',
      'quadro de restrições',
      'aba 6',
      'aba 9',
      'aba 2',
      'aba 4.1',
      'aba 4.2',
      'aba 1.4',
      '4.1',
      '4.2',
      '1.4',
    ],
    screen: 'geral',
    body: `## Os quatro papéis

Cada pessoa cadastrada tem um papel, mostrado embaixo do nome na lateral, que vale em todas as obras liberadas para ela. Só administradores mudam papéis, na tela Configurações.

- **Consulta**: vê o que foi liberado e não altera nada. É o papel de quem acaba de ser cadastrado.
- **Planejador**: edita o planejamento das obras liberadas.
- **Gestor**: tudo do planejador, mais cadastrar obra, liberar vagão em caráter excepcional e reabrir vagão terminal.
- **Admin**: tudo o que o gestor pode, mais administrar pessoas e acessos, ver todos os módulos e alterar semanas já encerradas do curto prazo.

| O que fazer | Consulta | Planejador | Gestor | Admin |
| --- | --- | --- | --- | --- |
| Ver as obras liberadas e, nos módulos liberados, planilha semanal, indicadores, PDFs e tempo | Sim | Sim | Sim | Sim |
| Editar a planilha do curto prazo (linhas, apontamento Sim/Não, causa, justificativa) | Não | Se liberado | Se liberado | Sim |
| Alterar linhas de semana já encerrada (a partir da quarta-feira seguinte) | Não | Não | Não | Sim |
| Cadastrar, editar e excluir empreiteiros e equipes | Não | Sim | Sim | Sim |
| Definir a semana 1 e o local da obra | Não | Sim | Sim | Sim |
| Editar nos demais módulos que a classe libera (terminalidade, longo prazo, vagões, médio prazo, Quadro de Restrições...) | Não | Se liberado | Se liberado | Sim |
| Cadastrar obra | Não | Não | Sim | Sim |
| Liberar vagão em caráter excepcional | Não | Não | Sim | Sim |
| Reabrir vagão terminal | Não | Não | Sim | Sim |
| Cadastrar usuários, definir papel, liberar obras, montar as classes de usuário e dar classes, excluir perfil, ver quem aguarda liberação | Não | Não | Não | Sim |
| Ver todos os módulos sem classe; abrir Configurações e Agente de IA | Não | Não | Não | Sim |
| Lançar e finalizar apontamentos na Vistoria de segurança (aba 4.1, módulo "Segurança do trabalho") | Só o papel TST, com o módulo na classe | Não | Não | Sim |
| Só finalizar apontamentos em aberto na Vistoria de segurança (aba 4.1) | Com "Concluir apontamentos" e o módulo nas classes | Com os dois nas classes | Com os dois nas classes | Sim |

O papel **TST** (técnico de segurança do trabalho) é, no resto do sistema, igual ao Consulta: só vê. A diferença é a aba 4.1, "Vistoria de segurança" (antiga aba 6), onde ele lança, edita, finaliza e reabre os apontamentos, e a aba 4.2, "Checklist de equipamentos", onde ele grava as inspeções (o cadastro do checklist é só do admin). Desde 12/11/2026 o papel sozinho não basta: o TST também precisa ter os módulos **"Segurança do trabalho"** e **"Checklist de equipamentos"** numa das suas classes de usuário, senão as abas nem aparecem para ele. Ao marcar alguém como TST, o administrador dá também uma classe com esses dois módulos (a classe "Segurança do trabalho" que veio pronta tem os dois).

Regras que valem para todos:

- **Obra liberada é por pessoa, menos para o administrador.** Desde 24/11/2026 o administrador vê **todas as obras**: obra nova entra sozinha para todos os admins, quem vira admin recebe todas, e na grade de Configurações as células de obra do admin ficam marcadas em cinza, sem clique (tentar revogar dá "Administradores veem todas as obras. Para tirar uma obra, mude antes o papel da pessoa."). Os demais papéis só veem as obras liberadas para eles. Se alguém não consegue cadastrar uma obra por "Código de obra já utilizado." e não a vê na lista, a obra já existe e falta um administrador liberá-la para essa pessoa. Alterar obra não liberada dá "Você não tem acesso a esta obra."
- Quem é Consulta recebe **"Seu perfil permite apenas consulta."** ao tentar alterar algo; os botões de edição nem aparecem.
- Um administrador não tira o próprio papel de admin nem exclui o próprio perfil: outro admin faz isso.

## Módulos: abertos a todos e liberados pela classe de usuário

Desde 20/12/2026 o módulo não se libera mais pessoa a pessoa: o administrador define, em Configurações, no quadro **"Classes de usuário"**, o que cada classe acessa, e dá a cada pessoa ao menos uma classe; quem tem duas ou mais recebe a soma (detalhes na seção das classes de usuário). Os módulos liberados aparecem só para quem os tem numa das suas classes. Desde 08/11/2026 o curto prazo e a terminalidade fazem parte desse grupo; antes eram abertos a todos. Desde 12/11/2026 também fazem parte a **Vistoria de segurança** (4.1), o **Checklist de equipamentos** (4.2) e o **Quadro de Restrições** (1.4): a segurança era aberta a todos para consulta, e o quadro vinha junto com o módulo Vagões.

**Abertos a todos** (basta ter a obra liberada): só a lista de obras, a aba **0 "Dashboard da obra"** (cada quadro só aparece para quem pode abrir o módulo de origem) e **"Configurações da obra"** (em Apoio). O **Dashboard geral** segue a regra dele (duas obras ou mais, e sempre admin e desenvolvedor); a aba **"Suprimentos"** dele depende do módulo **Suprimentos** (desde 15/12/2026; o antigo módulo Compras, com as mesmas liberações). A tela "Configurações" geral é só de administradores, menos as seções **"Suprimentos"** e **"Macrofluxo padrão"**, que quem tem o módulo Suprimentos também edita (o de-para de uma obra, também quem tem o Longo prazo sem ser consulta).

**Liberados pela classe de usuário** (o administrador marca o módulo na classe, em Configurações → "Classes de usuário", e dá a classe à pessoa na grade de usuários, visão "Classes"):

- No grupo **1 · Prazo**: aba 1.1 **"Cronograma de longo prazo"**; aba 1.2 **"Cronograma de médio prazo"**; aba 1.3 **"Cronograma de curto prazo"**; aba 1.4 **"Quadro de Restrições"** (marca própria, separada da de "Vagões" desde 12/11/2026). O módulo **"Vagões"** libera o **Planejamento de vagão**, que não tem item no menu: aparece como o botão "Planejamento de vagão" dentro da aba 1.1.
- No grupo **2 · Custo** (desde 19/12/2026): aba 2.1 **"Controle de custos"**.
- No grupo **3 · Controles de obra**: aba 3.1 **"Terminalidade"**, aba 3.2 **"Histograma de mão de obra"**, aba 3.3 **"Controle de produtividade"** aba 3.4 **"Diário de Obra"** (desde 24/11/2026) e aba 3.5 **"Estoque"** (desde 30/11/2026). O módulo **"Suprimentos"** (desde 15/12/2026; de 09/12 a 15/12/2026 era o módulo "Compras" da central de compras, e as liberações continuaram), que não é aba da obra: libera a aba **"Suprimentos" do Dashboard geral** (cronograma de suprimentos) e os cadastros **Suprimentos** e **Macrofluxo padrão** em Configurações.
- No grupo **4 · SST**: aba 4.1 **"Vistoria de segurança"** (módulo "Segurança do trabalho", com a permissão "Concluir apontamentos" à parte) e aba 4.2 **"Checklist de equipamentos"**. Dentro delas as regras de gravação não mudaram: quem tem o módulo consulta, só TST e admin gravam, e o cadastro do checklist é só do admin.
- Em Apoio: **"Modelo federado"**, **"Arquivos IFC"**, **"Dívidas"** e **"Integrações"**.

Administradores e desenvolvedores veem todos sem classe. A classe não muda o papel: quem é Consulta continua só vendo, mesmo com o módulo na classe. Os quatro avisos por e-mail (lista de presença, embargo, divergência de nota e empresa sem ligação com o Sienge) não abrem tela e continuam marcados por pessoa.

O **link ou QR do operador** do Checklist de equipamentos continua sem login e não depende de módulo.

Quem já usava o curto prazo e a terminalidade em 08/11/2026 continuou com os dois liberados. O mesmo valeu em 12/11/2026 (migração 0049): todo não-admin ganhou "Segurança do trabalho" e "Checklist de equipamentos", e quem tinha "Vagões" ganhou o "Quadro de Restrições". Na troca para as classes (20/12/2026) ninguém ganhou nem perdeu acesso: quem batia exatamente com uma classe saiu com ela; os demais ficaram com o **"acesso anterior"** (a lista de módulos que já tinham) até o administrador aplicar uma classe. Quem chega pelo Portal começa sem classe e sem módulo; quem o administrador cadastra já nasce com a classe escolhida.

### O que acontece sem o módulo

- O item **não aparece** na lateral nem na faixa de abas do celular; a numeração das abas não muda (é normal ver, por exemplo, só a 0, a 1.3, a 3.1 e a 4.1), e um grupo sem nenhuma aba liberada não aparece.
- O endereço de uma aba não liberada **redireciona para o Dashboard da obra** (aba 0) da mesma obra, sem mensagem. Até 08/11/2026 o desvio era para o curto prazo.
- O modo de campo da terminalidade ("/campo/terminalidade") e os PDFs do curto prazo e da terminalidade também recusam quem não tem o módulo.
- Sem o módulo "Vagões", o botão "Planejamento de vagão" não aparece na aba 1.1.
- Um pedido feito pela tela a um módulo não liberado responde **"Módulo não liberado para você. Peça a liberação a um administrador."** (até 08/11/2026, "Módulo disponível apenas para desenvolvimento."). Peça a um administrador uma classe que inclua o módulo (ou que ele o marque na sua classe, o que vale para todos dela).`,
  },
  {
    id: 'obras-lista',
    title: 'Lista de obras e cadastro de obra',
    summary: 'O que os cartões da tela "Obras" mostram, como abrir uma obra, quem cadastra obra nova e o que preencher.',
    keywords: [
      'obras',
      'lista de obras',
      'cartão da obra',
      'abrir obra',
      'cadastrar obra',
      'nova obra',
      'código da obra',
      'em dia',
      'atenção',
      'crítico',
      'ppc da semana',
      'restrições vencidas',
      'takt vencido',
      'não vejo a obra',
      'excluir obra',
    ],
    screen: 'obras',
    body: `## A tela "Obras" ("/obras")

É a primeira tela depois do login e o ponto de partida para qualquer obra. Ela mostra **um cartão por obra liberada para você**; obras não liberadas não aparecem. Se a lista vier vazia, a mensagem é "Você ainda não tem acesso a nenhuma obra. Peça a um administrador para liberar em Configurações." Não há campo de pesquisa nesta tela.

### O que cada cartão mostra

- O **código** e o **nome** da obra.
- Um **selo de saúde**: "Em dia", "Atenção", "Crítico" ou "Sem apuração". Vale o pior dos três indicadores do cartão; a cor da barra no topo e da borda acompanha o selo.
- **"PPC da semana"**: o PPC da última semana em que todos os compromissos foram apontados (Sim ou Não). Verde a partir de 80%, amarelo a partir de 60%, vermelho abaixo disso; "—" e "Sem semana apurada" quando nenhuma semana foi fechada por completo. Embaixo, "Semana de dd/mm" diz qual semana foi lida. A semana atual, ainda aberta, não entra.
- **"Restrições vencidas"**: restrições abertas com prazo vencido. Uma só já deixa a obra em "Crítico", mesmo com PPC bom, porque é ela que vai parar a frente.
- **"Takt vencido"**: vagões com o período estourado. Conta como "Atenção".
- **"Progresso em produção · N vagões"**: aparece quando a obra tem vagões em produção; é o progresso ponderado das atividades desses vagões.

Os indicadores de restrições e vagões vêm do longo prazo e dos vagões; numa obra que só usa o curto prazo eles ficam em zero e "Em dia".

### Abrir a obra

O cartão inteiro é um link ("Abrir planejamento"): clique em qualquer ponto dele. A obra abre na aba 0, "Dashboard da obra", que é aberta a todos que têm a obra. Depois, troque de aba pela lateral ou pela faixa de abas do celular; só aparecem as abas liberadas para você.

### Cadastrar obra

O botão **"Cadastrar obra"**, ao lado do título, aparece só para **gestores e administradores**. Ele abre uma gaveta com dois campos:

- **"Nome da obra"**.
- **"Código"**: a sigla curta usada nos cabeçalhos e nas colunas da grade de usuários (ex.: "MZN"). Não pode repetir o de outra obra: o sistema recusa com "Código de obra já utilizado."

Clique em **"Salvar"** (ou "Cancelar"). Ao salvar, a obra **já fica liberada para quem a cadastrou** e abre em seguida; para as demais pessoas, um administrador precisa liberá-la na grade de Configurações. Em seguida, cadastre os empreiteiros e as equipes e defina a semana 1 em "Configurações da obra".

### Perguntas frequentes

- **Cadastrei a obra e meu colega não vê.** Liberar obra é por pessoa: um administrador marca a célula da pessoa na coluna da obra, em Configurações.
- **Dá para excluir uma obra?** Só **administradores**, em **Configurações da obra**, no bloco **"Excluir obra"**, no fim da página: "Excluir esta obra…" mostra o que sai junto e pede para digitar o código da obra; "Excluir definitivamente" apaga a obra e tudo o que é dela (curto, médio e longo prazo, vagões, equipes, IFC, terminalidade com as fotos, configurações e o acesso de todos), para todas as pessoas. **Não dá para desfazer.** Ficam só o histórico de alterações e o consumo de IA do mês. Gestor cadastra obra, mas não exclui. Não existe "desativar".
- **O PPC do cartão não bate com o da planilha.** O cartão lê só a última semana com todos os compromissos apontados; a planilha pode estar mostrando a semana atual, ainda aberta.`,
  },
  {
    id: 'configuracoes-usuarios-acessos',
    title: 'Configurações (admin): usuários, acessos, banco de dados e versões',
    summary:
      'Tela do administrador: cadastrar usuário, quem aguarda liberação, grade pessoa × obra, × classe ou acesso final, lote, papel, TST, excluir, migrações, versões.',
    keywords: [
      'configurações',
      'cadastrar usuário',
      'convidar',
      'liberar obra',
      'liberar acesso',
      'revogar acesso',
      'liberar em lote',
      'várias pessoas de uma vez',
      'selecionar vários usuários',
      'grade de usuários',
      'pessoa por obra',
      'módulos',
      'definir papel',
      'mudar papel',
      'marcar como tst',
      'visão classes',
      'coluna aviso de divergência de nota',
      'excluir usuário',
      'pedidos de acesso',
      'aguardando liberação',
      'banco de dados',
      'migração',
      'versão do sistema',
      'histórico de versões',
      'publicação subiu',
    ],
    screen: 'configuracoes-gerais',
    body: `## A tela "Configurações" ("/configuracoes")

Fica no grupo **"Administração"** da lateral e só aparece para quem tem papel **Admin**; quem não é admin vê "Acesso restrito a administradores."

Os blocos são **"Classes de usuário"** (desde 20/12/2026; o que cada classe acessa, na seção das classes de usuário), "Usuários e acessos", "Suprimentos" e "Macrofluxo padrão" (do cronograma de suprimentos), "Banco de dados" e "Versões do sistema" (desde 01/12/2026). O "Takt por obra" saiu em 20/12/2026. No mesmo grupo da lateral, o link **"Agente de IA"** mostra ao administrador o consumo e os limites da assistente Claudia (outra seção).

## Usuários e acessos

### Aguardando liberação

Desde 01/12/2026 a entrada é só pelo Portal Inteligência, e os antigos "Pedidos de acesso" da tela de login saíram. Quem o Portal libera e ainda não tinha cadastro entra sozinho, como **Consulta, sem obras e sem classe**, e não vê nada. O painel **"Aguardando liberação"** só aparece quando há alguém assim (quem não é admin e ainda não tem obra liberada ou classe de usuário): mostra o nome e o e-mail de cada uma. Libere as obras (visão "Obras") e dê a classe (visão "Classes") na grade logo abaixo; os filtros "Sem obra liberada" e "Sem classe" mostram essas pessoas. Quem não deve usar o Obra 360 se revoga no Portal: excluir o perfil aqui não basta, porque ela entra de novo como Consulta sem obra.

### Cadastrar usuário

Serve para a pessoa já chegar com papel e classe, sem passar por "Aguardando liberação". Informe o **"E-mail"** (@atrincorporadora.com.br ou @taktengenharia.com.br; para um e-mail de fora, como um Gmail de empreiteiro, marque a confirmação de **conta externa** que aparece), o **"Nome (opcional)"** (vazio, vale o começo do e-mail), o **"Papel"** (Consulta, TST, Planejador, Gestor ou Admin) e, desde 20/12/2026, **ao menos uma classe de usuário** (para Admin não é pedida), e clique em **"Cadastrar"**. O usuário novo começa sem obras e com os módulos das classes escolhidas: libere as obras na grade. Para um TST, escolha uma classe com "Segurança do trabalho" e "Checklist de equipamentos": sem eles, as abas 4.1 e 4.2 não aparecem para ele. **Nenhum e-mail é enviado**: avise a pessoa para entrar pelo Portal Inteligência com esse e-mail; o Obra 360 precisa estar liberado para ela no Portal. Se ela já usa outro sistema da empresa com a mesma conta, a conta é reaproveitada. Desde 01/12/2026, se essa conta reaproveitada foi criada fora do Obra 360 e o Portal não tem como confirmar a origem dela, o perfil é criado, mas aparece o aviso **"[e-mail] cadastrado, mas ainda não entra."**, que fica na tela até você fechar: o Portal recusaria a entrada como "conta não verificada", e só o Thiago (AIRON Labs), que administra o Portal, libera essa conta. Mande a ele o e-mail da pessoa.

Mensagens: "Só contas @... podem ser cadastradas." (domínio errado), "Escolha ao menos uma classe para a pessoa." (faltou a classe), "Usuário já cadastrado. Altere o papel e as obras na lista abaixo." e "[e-mail] cadastrado, mas ainda não entra." (conta reaproveitada que o Portal recusaria; chame o Thiago).

### A grade de acessos

Uma linha por pessoa (nome, e-mail e, na sua, o selo "você") e uma coluna por obra, com código, nome e quantos dos listados têm aquela obra. Célula marcada é obra liberada: **clique para liberar ou revogar; vale na hora, sem botão de salvar.** Quem não tem a obra não a vê na lista de obras; quem não tem nenhuma recebe "Sem obra liberada" na linha. Se o servidor recusar, o aviso "Não foi possível salvar." explica e a célula volta.

- **"Obras" / "Classes" / "Acesso final"** troca as colunas (até 20/12/2026 eram "Obras" / "Módulos"). Em **"Classes"**, uma coluna por classe de usuário: clique para dar ou tirar a classe da pessoa (vale na hora; a última classe de alguém não sai com um clique). As quatro últimas colunas da visão Classes são os **avisos por e-mail**, que não abrem tela e continuam por pessoa: **"Aviso da lista de presença"** (histograma), **"Aviso de embargo"** (o engenheiro da obra recebe, com os TSTs, o e-mail da 3ª não conformidade seguida no checklist), **"Aviso de divergência de nota"** (a nota da entrada de nota, aba 3.5, não bate com o pedido de compra) e **"Aviso de empresa sem ligação com o Sienge"** (Diário de Obra). Valem nas obras liberadas para a pessoa e, para o admin, só se marcados. **"Acesso final"** é só para conferir: a grade de módulos de antes (longo prazo, vagões, médio prazo, curto prazo, Quadro de Restrições, Controle de custos, terminalidade, histograma, controle de produtividade, Diário de Obra, Estoque, Suprimentos (desde 09/12/2026, com o nome Compras até 15/12), segurança do trabalho, Concluir apontamentos, checklist de equipamentos, modelo federado, arquivos IFC, dívidas e integrações), com o que a pessoa abre de fato e de qual classe veio cada marca; a do acesso anterior aparece em âmbar. Os abertos a todos não viram coluna: são só o Dashboard da obra e as Configurações da obra. O quadro das classes, o "acesso anterior" e a sugestão de classe estão na seção das classes de usuário.
- **Várias pessoas de uma vez (liberação em lote):** marque a caixa ao lado do nome de cada pessoa. A caixa do cabeçalho "Usuário" marca todos os listados (com filtro, só os filtrados), e Shift+clique marca o intervalo entre duas caixas. Aparece uma barra com "N usuários selecionados" e três campos, **"Obras"**, **"Classes"** e **"Avisos"** (até 20/12/2026, "Obras" e "Módulos"), em qualquer visão da grade: escolha o que for no mesmo lote, e clique em **"Liberar para N pessoas"** ou **"Revogar de N pessoas"**. O número conta só quem muda de fato; quem já tem (ou já não tem) fica como está, e Revogar **nunca tira a única classe** de alguém. Revogar pede confirmação; liberar vale na hora. A seleção continua ao pesquisar e filtrar, então dá para montar a turma pesquisando nome a nome; quem saiu da lista continua marcado e entra no lote, e a barra avisa ("N estão fora da lista atual e também entram"). Admin não precisa de classe; os avisos valem para ele se marcados. "Limpar seleção" desmarca todos. Papel e exclusão continuam linha a linha.
- **"Pesquisar nome ou e-mail"**: cada palavra digitada precisa aparecer, sem diferença de acento. Filtros **"Todos os papéis"**, **"Todas as obras"** (com "Sem obra liberada" e "Com acesso a [obra]") e **"Todas as classes"** (uma classe, "Sem classe" ou "Acesso anterior (a conferir)"); "Limpar filtros" desfaz. O contador diz "N de M usuários".
- Clique em **"Usuário"** ou **"Papel"** no cabeçalho para ordenar; de novo, inverte.
- **"Papel"**: a lista troca o papel assim que você escolhe outro: Consulta, TST, Planejador, Gestor ou Admin. O **TST** (técnico de segurança do trabalho) lança e finaliza apontamentos na aba 4.1, Vistoria de segurança (antiga aba 6), e grava as inspeções da aba 4.2, Checklist de equipamentos, nas obras liberadas para a pessoa, e consulta o resto do sistema; ao escolher, aparece "[nome] agora é TST.". **O papel não libera as abas:** ao marcar alguém como TST, dê também, na visão "Classes", uma classe com "Segurança do trabalho" e "Checklist de equipamentos" (a classe "Segurança do trabalho" tem os dois). O Admin também lança na aba 4.1. Na sua própria linha fica travado ("Ninguém tira o próprio acesso de administrador."). Quem estava com a aba 4.1 aberta precisa recarregá-la (no celular, atualizar a obra no modo de campo).
- **Excluir**: a lixeira no fim da linha, depois de confirmar "Excluir [nome]?". A pessoa perde o perfil no Obra 360 (papel, obras, classes e avisos); **a conta e o acesso aos outros sistemas da ATR continuam**. Se o Obra 360 continuar liberado para ela no Portal, ela volta a entrar como Consulta, sem obra: para tirar o acesso de vez, revogue também no Portal. Não aparece na sua própria linha.

## Banco de dados

Mostra "N de M migrações aplicadas · verificado em ..." e uma tabela com "Situação" ("Aplicada", "Faltando" ou "Faltando · crítica"), "Migração", "O que faz" e "Sem ela". Falta de uma **crítica** faz as telas não carregarem; falta de uma **opcional** desliga só a funcionalidade dela (por exemplo, salvar a semana 1 ou o local da obra). Quem aplica migrações é quem mantém o sistema; depois, **"Verificar de novo"** confere se entrou.

## Versões do sistema

Desde 01/12/2026. Lista cada publicação do Obra 360, da mais nova para a mais antiga: "Versão", "Data", "Tipo" ("Evolução", "Funcionalidade nova" ou "Correção e melhoria"), "O que mudou" e "Commit". A primeira linha, marcada **"Em uso"**, é a versão que está rodando, a mesma da lateral. O número segue **V A.B.C**: A muda em evoluções grandes (como troca de domínio ou de servidor), B em funcionalidade nova e C em correções e pequenas melhorias; ao subir um número, os da direita voltam a 1 (V3.3.2 → V3.4.1 → V4.1.1). Quem publica anota a versão; a tela só mostra.`,
  },
  {
    id: 'configuracoes-classes-usuario',
    title: 'Classes de usuário: o que cada classe acessa e as classes de cada pessoa',
    summary:
      'Quadro "Classes de usuário" (módulos por classe, salvar, criar, duplicar, excluir), visões Classes e Acesso final, acesso anterior e sugestão.',
    keywords: [
      'classe de usuário',
      'classes de usuário',
      'nova classe',
      'duplicar classe',
      'excluir classe',
      'renomear classe',
      'dar classe',
      'tirar classe',
      'trocar a classe',
      'acesso final',
      'acesso anterior',
      'sem classe',
      'sugestão de classe',
      'salvar alterações',
      'liberar módulo',
      'liberar segurança do trabalho',
      'liberar checklist de equipamentos',
      'liberar quadro de restrições',
    ],
    screen: 'configuracoes-gerais',
    body: `## Classes de usuário (desde 20/12/2026)

Desde 20/12/2026 o acesso aos módulos não se libera mais pessoa a pessoa. Uma **classe de usuário** é um conjunto de módulos e permissões definido uma vez (por exemplo, "Engenharia da obra" ou "Segurança do trabalho"). O administrador dá a cada pessoa **ao menos uma classe**, e ela abre o que estiver marcado nas classes dela; com duas classes ou mais, recebe a **soma**. Só administradores veem e mudam as classes, em **Configurações**.

Continuam **por pessoa**, fora das classes:

- o **papel** (Consulta, TST, Planejador, Gestor ou Admin): a classe diz quais telas a pessoa abre; o papel, se ela edita;
- as **obras** (visão "Obras" da grade): a classe vale em todas as obras liberadas para a pessoa;
- os quatro **avisos por e-mail** ("Aviso da lista de presença", "Aviso de embargo", "Aviso de divergência de nota" e "Aviso de empresa sem ligação com o Sienge"): dizem quem recebe e-mail na obra, não o que a pessoa abre.

O **administrador** vê todos os módulos e não precisa de classe; os avisos valem para ele só se marcados.

## O quadro "Classes de usuário"

Cada **coluna é uma classe** (com quantas pessoas a têm) e cada **linha, um módulo do menu**, mais as permissões que não são tela, como "Concluir apontamentos". O Dashboard da obra e as Configurações da obra continuam abertos a todos e não entram.

- **Marcar ou desmarcar**: clique na célula. A marca fica **pendente** (tracejada) até **"Salvar alterações"**; "Descartar" desfaz. Antes de salvar, a barra diz quem ganha e quem perde cada módulo, descontando quem continua com ele por outra classe. Salvo, vale na hora para todos da classe.
- **Clique no nome da classe** para renomear, mudar a descrição, **duplicar** ou **excluir**. O nome tem até 60 caracteres e não repete outro ("Já existe uma classe com esse nome."); a descrição, até 240.
- **Excluir** só quando ninguém tem a classe. Com membros, o aviso diz quantos são ("N pessoas ainda têm esta classe. Troque a classe delas antes de excluir."), e o filtro de classe da grade mostra quem.
- **"+ Nova classe"** cria outra; **"Duplicar classe"** cria uma cópia com as mesmas marcas, para ajustar.

Vieram 8 classes prontas, tiradas das liberações de 20/12/2026, que podem ser renomeadas e ajustadas: **Engenharia da obra**, **Coordenação de obras**, **Planejamento corporativo**, **Suprimentos**, **Administrativo de obra**, **Segurança do trabalho** (vistoria e checklist), **Diretoria** e **Concluir apontamentos**. Esta última é **complementar**: só tem a permissão de finalizar apontamentos de segurança com a foto da correção, sem ser TST, e se soma à classe principal (vale junto com o módulo "Segurança do trabalho"). Não existe um módulo a mais marcado só numa pessoa: caso fora do padrão vira classe complementar.

## Na grade de usuários

- **Visão "Classes"**: uma coluna por classe; clique na célula para **dar ou tirar a classe** da pessoa (vale na hora). **A última classe de alguém não sai com um clique** ("Toda pessoa precisa de ao menos uma classe. Dê outra classe antes de retirar esta."): para trocar, dê a nova e depois retire a antiga; para cortar todo o acesso, retire as obras ou exclua o usuário. Nas linhas de admin as células de classe ficam em cinza, sem clique. As quatro últimas colunas são os avisos por e-mail, marcados pessoa a pessoa, também na linha do admin.
- **Visão "Acesso final"**: só leitura. É a grade de módulos de antes, com o que a pessoa abre de fato e, em cada marca, de qual classe ela veio; a marca do acesso anterior aparece em âmbar.
- **Lote**: a barra de seleção tem "Obras", "Classes" e "Avisos". Liberar e Revogar contam só quem muda, e a revogação nunca tira a única classe de alguém (essa pessoa fica como está).
- **"Cadastrar usuário"** pede o papel e ao menos uma classe ("Escolha ao menos uma classe para a pessoa."); para Admin, a classe não é pedida.

### Sem classe e acesso anterior

- **"Sem classe"**: quem entrou pelo Portal e ainda não recebeu classe. Não abre módulo nenhum e aparece em "Aguardando liberação" até ter obra e classe.
- **"Acesso anterior"**: quem não recebeu classe na troca de 20/12/2026 e ficou com a lista de módulos que tinha, sem perder nada. Esse acesso não se edita por célula. Ao lado vem uma **sugestão** de classe, com o que a pessoa ganharia, e o botão **"Aplicar"**, que troca o acesso anterior pela classe sugerida; também dá para escolher outra classe, uma pessoa por vez ou em lote. O filtro "Acesso anterior (a conferir)" mostra quem falta.

Na troca ninguém ganhou nem perdeu acesso: quem batia exatamente com uma classe (ou com uma classe mais a complementar) saiu com ela; os demais ficaram com o acesso anterior.

A Claudia não cria, não muda nem dá classes: isso fica com o administrador, nesta tela.`,
  },
  {
    id: 'obra-configuracoes-equipes',
    title: 'Configurações da obra: empreiteiros e equipes',
    summary:
      'Cadastrar empreiteiro e equipe com capacidade semanal, editar, buscar, vínculos, exclusão recusada e ligação ao portal do Hub.',
    keywords: [
      'configurações da obra',
      'equipe',
      'equipes',
      'empreiteiro',
      'empresa',
      'cadastrar equipe',
      'nova equipe',
      'capacidade semanal',
      'atividades por semana',
      'excluir equipe',
      'equipe com vínculos',
      'grafias',
      'adicionar equipe',
      'quem executa',
      'portal do hub',
      'ligar ao portal',
      'cadastrar na obra',
    ],
    screen: 'configuracoes',
    body: `## Configurações da obra

Fica no grupo **"Apoio"** da lateral e é aberta a todos que têm a obra liberada. O cabeçalho mostra "Apoio · código · nome da obra" e o "Como funciona" com o resumo. A tela tem quatro seções: **"Empreiteiros e equipes"**, **"Numeração das semanas"**, **"Local da obra"** e **"Cadastros da terminalidade"** (pavimentos e unidades, tipos de pendência e responsáveis ATR, tratados na seção da terminalidade). Administradores veem ainda, no fim, **"Excluir obra"** (ver a seção da lista de obras). Quem tem perfil **Consulta** vê tudo, mas não edita: a tela avisa "Seu perfil permite consulta ao cadastro." Planejador, gestor e admin editam.

## Empreiteiros e equipes

É o cadastro de quem executa. As mesmas equipes aparecem como opção de equipe na planilha do curto prazo e como recurso no médio prazo. Três cartões resumem: **"Empreiteiros"**, **"Equipes cadastradas"** e **"Equipes com vínculos"** (com "N sem vínculo").

### Cadastrar

Clique em **"Novo empreiteiro / equipe"**. A gaveta pede:

- **"Empreiteiro / empresa"**: o nome da empresa. O campo sugere os já cadastrados; use sempre a mesma grafia para as equipes da mesma empresa.
- **"Nome da equipe"** (ex.: "Alvenaria · equipe 01").
- **"Capacidade (atividades / semana)"**: número inteiro, no mínimo 1. É quantas atividades a equipe atende por semana, o que sinaliza sobrecarga no médio prazo.

**"Cadastrar equipe"** salva ("Equipe cadastrada e disponível nos dois planejamentos."). Para mais uma equipe de um empreiteiro já cadastrado, abra-o na lista e use **"Adicionar equipe"**: o formulário aparece na própria linha, só com nome e capacidade.

### A lista "Recursos da obra"

Uma linha por empreiteiro, com o total de equipes, a capacidade somada ("N atividades / semana") e os vínculos ("sem vínculos" ou "N vínculos"). Clique na linha para abrir as equipes. O campo **"Buscar empreiteiro ou equipe"** filtra pelos nomes; se a busca bater só numa equipe, o empreiteiro dela abre sozinho. "Empresa não informada" é um cadastro sem empreiteiro.

O aviso **"N grafias"** significa que o mesmo empreiteiro foi escrito de jeitos diferentes (ex.: "Alfa" e "ALFA Ltda"). Edite as equipes e unifique a grafia.

Em cada equipe:

- **Capacidade** editável na própria linha: grava ao sair do campo ou com Enter. Valor inválido mostra "Capacidade inválida." e o campo volta ao anterior.
- **Vínculos**: "N no médio", "N no curto", "N em atividades", "N em linhas de base" dizem onde a equipe aparece. Contam registros antigos também, então não são a carga da semana. "N no curto" só aparece para quem tem o curto prazo liberado.
- **"Editar"** abre a equipe na gaveta e mantém os vínculos; mudar o nome não altera o que já foi gravado nos compromissos semanais.
- **Lixeira**: exclui, depois de confirmar, só equipe **sem vínculo**. Com vínculos ela fica desabilitada ("A equipe tem vínculos. Preserve o cadastro ou remova suas alocações antes de excluir.").

### Mensagens comuns

- "Equipe já cadastrada nesta obra para esta empresa.": mesmo empreiteiro e mesmo nome de equipe.
- "Capacidade deve ser um número inteiro positivo de atividades por semana."
- "Esta equipe tem compromissos na planilha semanal. Remova a alocação antes de excluir a equipe." (e variantes para atividades, médio prazo e linhas de base): troque a equipe nas linhas que a usam ou mantenha o cadastro.

### Ligação ao portal do Hub (10/12/2026)

Cada empresa da lista pode ser ligada ao empreiteiro do **cadastro único do Hub de Engenharia** (o mesmo da FVS e do portal do SST, com CNPJ). Ligada, as NCs da FVS desse empreiteiro chegam a ela no painel "NCs da FVS" do curto prazo mesmo com o nome escrito de outro jeito; sem ligação, valem só os nomes parecidos. A lista do portal é lida no servidor quando a seção aparece na tela.

- **Faixa "Portal do Hub"**, no topo da lista: "N de M ligados" com uma barra, o selo "N sugestões pelo nome", o botão **"Ligar as N sugestões"** (o aviso traz **"Desfazer"**), a caixa **"Só não ligados"** e **"Reler"**, que consulta o portal de novo. Se o portal estiver fora do ar ou faltar a migração, a faixa diz o motivo e a lista funciona como antes, sem as ações.
- **Na linha de cada empresa**: **"Ligado"** (verde) com razão social, CNPJ e NCs abertas, e os botões **"Trocar"** e **"Desligar"** (pede confirmação); **"Sugestão"** (âmbar), achada pelo nome, com **"Ligar"** direto ou **"Outro…"**; **"Não ligado"**, com **"Ligar ao portal…"** ("vários nomes parecidos no portal · escolha" quando há mais de um candidato); mão de obra própria aparece como "Própria · não se liga ao portal".
- **"Ligar ao portal…"** e **"Trocar"** abrem uma janela com os empreiteiros do portal nesta obra (razão social, CNPJ, NCs abertas e colaboradores ativos), busca por nome ou CNPJ e os parecidos primeiro. Quem já está ligado a outra empresa aparece como "já ligado a [empresa]" e não pode ser escolhido: **um empreiteiro do portal vai para uma empresa só por obra**.
- **NCs abertas** nesses textos são as NCs da FVS em que o empreiteiro é quem corrige, contando as em correção (como no painel do curto prazo). Duas marcas vêm do portal: **"inativo no Hub"** (o empreiteiro foi inativado no cadastro do Hub, mas continua vinculado à obra) e **"sem vínculo com a obra no Hub"** (tem NC na obra sem estar vinculado a ela no Hub nem ter gente no portal do SST).
- **"No portal desta obra, sem cadastro aqui · N"**, abaixo da lista: empreiteiros que a FVS e o portal do SST têm na obra e que não estão no cadastro, os inativos no Hub por último. **"Cadastrar na obra"** cria o empreiteiro com a razão social do portal, uma equipe "Geral" de capacidade 1 (ajuste depois) e já liga.

A ligação segue a empresa: renomear só acento ou maiúscula não a perde. Liga e desliga quem edita o cadastro; Consulta só vê.

Embaixo da lista, **"Alocar recursos: Curto prazo"** leva à planilha onde as equipes são usadas; o atalho só aparece para quem tem o curto prazo liberado.`,
  },
  {
    id: 'obra-configuracoes-semana-local',
    title: 'Configurações da obra: semana 1, local da obra, locais da obra e orçamento do Sienge',
    summary:
      'Semana 1 que numera o curto prazo, local da obra (tempo nos PDFs), locais da obra (torres e pavimentos da coluna Local) e o empreendimento do Sienge.',
    keywords: [
      'semana 1',
      'numeração das semanas',
      'número da semana',
      'semana errada',
      'numeração automática',
      'local da obra',
      'endereço da obra',
      'coordenadas',
      'previsão do tempo',
      'clima',
      'tempo no pdf',
      'ver o tempo desta semana',
      'remover local',
      'locais da obra',
      'cadastrar locais',
      'onde cadastro os locais',
      'torre',
      'pavimento',
      'coluna local',
      'sienge',
      'orçamento do sienge',
      'empreendimento do sienge',
      'ligar a obra ao sienge',
      'conta do sienge',
      'sienge da dreamis',
    ],
    screen: 'configuracoes',
    body: `## Numeração das semanas (semana 1)

A planilha do curto prazo numera as semanas como a planilha que a equipe já usava ("semana 113"). Essa numeração nasce da **semana 1 da obra**, definida aqui. Sem semana 1, a numeração é automática e começa na primeira semana que tiver linha na planilha.

O painel mostra a situação atual: "Semana 1: dd/mm a dd/mm. A semana atual (dd/mm a dd/mm) é a N." ou "Sem semana 1 definida".

### Definir

Quem não é Consulta vê o formulário, com dois jeitos de informar:

- **"Pelo número da semana atual"**: digite em "Número da semana de dd/mm a dd/mm" o número que a semana de hoje tem na planilha da obra (ex.: 113). O sistema conta para trás até achar a semana 1.
- **"Pela data da semana 1"**: em "Qualquer dia da semana 1", escolha qualquer dia daquela semana; vale a segunda-feira dela.

Antes de gravar, uma linha confirma: "Semana 1 será dd/mm a dd/mm; a semana atual passa a ser a N." Clique em **"Salvar semana 1"**: "Semana 1 salva. A planilha do curto prazo já usa a nova numeração." A mudança vale para toda a planilha, inclusive semanas antigas. **"Voltar à numeração automática"** apaga a semana 1 definida.

Se a planilha mostrar números diferentes dos da obra, é aqui que se corrige: confira qual número a semana atual deveria ter e salve pelo número.

## Local da obra

A cidade ou o endereço da obra, com as coordenadas. Dele saem a **previsão do tempo** nos PDFs de planejamento do curto prazo e o **tempo observado** no PDF de fechamento. Sem local, os PDFs saem sem a faixa do tempo (e a tela do curto prazo pode avisar "Informe o local da obra em Configurações da obra para o PDF trazer o tempo.").

O painel mostra "Local: nome (latitude, longitude)" ou "Não informado."

### Buscar e salvar

Quem não é Consulta vê o campo **"Buscar o local"** (ou "Trocar o local"). Digite a cidade ou o endereço (ex.: "Curitiba, PR", ou rua e cidade) e espere a lista "Lugares encontrados" aparecer, após "Buscando…". **Clicar num lugar da lista já salva** ("Local da obra salvo."). Também dá para colar coordenadas (ex.: "-25.43, -49.27").

- "Nenhum lugar encontrado. Tente rua e cidade, só a cidade, ou cole as coordenadas." Simplifique a busca ou use as coordenadas do mapa.
- "Não foi possível buscar o local agora. Tente de novo em instantes." O serviço de endereços não respondeu.

**"Remover local"** tira o local depois de confirmar; os PDFs voltam a sair sem o tempo até um novo local ser informado.

### Ver o tempo desta semana

Com local salvo, o botão **"Ver o tempo desta semana"** (disponível também para Consulta) mostra a semana atual dia a dia: "segunda · Chuva · 18/27 °C · 12 mm". Os dias já medidos aparecem com "(observado)". "Previsão do tempo indisponível no momento." indica falha passageira do serviço de clima.

## Locais da obra

Não confundir com o "Local da obra" acima (a cidade). Aqui ficam os **locais dentro da obra**: torres, pavimentos e áreas ("Térreo", "5º pavimento", "Cobertura"), de cima para baixo como o prédio. É uma lista só por obra: ela dá as opções da coluna **"Local"** do curto prazo (e o filtro de local do PDF), da coluna **"Local"** do cronograma do médio prazo (e o filtro de local dele, desde 11/12/2026) e o eixo vertical da **Linha de Balanço** da aba 1.1, que abre a mesma lista em "Locais da obra".

O painel mostra os locais do topo para a base e a contagem, ou "Nenhum local cadastrado. Sem locais, a coluna Local do curto e do médio prazo fica travada."

### Cadastrar, renomear, ordenar e excluir

Quem não é Consulta clica em **"Cadastrar locais"** (ou "Cadastrar e ordenar locais", quando já há algum). Abre a gaveta "Locais da obra":

- **Cadastrar**: em "Cadastrar locais", um nome por linha, **da base ao topo**, e o botão "Cadastrar N locais". Os novos entram acima dos existentes. Nome repetido é recusado ("Já existe: …"); a obra aceita até 300 locais.
- **"Usar os locais dos vagões"** preenche a caixa com os locais do planejamento dos vagões, em ordem de altura, pulando os que já existem.
- **Renomear**: edite o nome na própria lista; grava ao sair do campo. O nome novo aparece em todas as linhas do curto prazo e nas tarefas do médio prazo.
- **Ordenar**: as setas sobem e descem o local.
- **Excluir**: a lixeira, depois de confirmar. As linhas do curto prazo e as tarefas do médio prazo que usavam o local ficam sem local (a tarefa do médio prazo volta a herdar o local do resumo, se ele tiver). Local com blocos na Linha de Balanço não pode ser excluído (o aviso diz quantos blocos).

Consulta vê a lista, mas não edita ("Seu perfil permite consulta aos locais.").

## Quem pode alterar e avisos

Planejador, gestor e admin com a obra liberada alteram a semana 1 e o local; Consulta só vê ("Seu perfil permite consulta ao local da obra."). Se aparecer um aviso amarelo pedindo para aplicar uma **migração**, a função ainda não está habilitada no banco: avise quem mantém o sistema. "Não foi possível ler a configuração. Atualize a página para tentar de novo." é falha de leitura momentânea.

## Orçamento do Sienge

Liga a obra a um **empreendimento do Sienge**. É dele que a visão Custos do longo prazo (aba 1.1) busca o orçamento pelo botão "Buscar do Sienge". O sistema só lê o Sienge; nada é alterado lá.

O painel mostra "Ligada ao empreendimento N" (com o nome, depois de aberta a lista) ou "Esta obra ainda não está ligada ao Sienge: o orçamento entra só por 'Colar do orçamento'". Quando a obra não é da ATR, a frase diz também a conta: "Ligada ao empreendimento 1 do Sienge da Dreamis". Todos veem a ligação; **só o administrador** escolhe, troca ou desfaz.

### Conta do Sienge (ATR ou Dreamis)

O Obra 360 fala com dois Sienges: o da **ATR**, onde estão as obras da ATR, e o da **Dreamis**, onde está o **Tauá** (obra tocada pela Takt; no Sienge da Dreamis o Tauá é o **empreendimento 1**). São bases separadas, com códigos próprios: o empreendimento 1 da Dreamis não tem nada a ver com um empreendimento 1 da ATR. Por isso o administrador escolhe primeiro, em **"Conta do Sienge"**, entre "ATR" e "Dreamis (Tauá)"; a lista de empreendimentos é lida dessa conta. Trocar a conta com a lista aberta relê a lista da conta nova, e a troca só vale ao salvar um empreendimento dela. A conta escolhida vale para tudo que a obra lê ou envia ao Sienge (orçamento, Diário de Obra e Estoque). Toda obra nasce na ATR; "Desfazer a ligação" também volta a obra para a ATR.

- **Escolher**: o administrador escolhe a "Conta do Sienge", clica em "Escolher o empreendimento" (ou "Trocar o empreendimento"), espera "Lendo os empreendimentos do Sienge…", escolhe na lista "Empreendimento do Sienge" e clica em "Salvar". No Sienge cada obra costuma ter dois empreendimentos, "(ADM)" e "(ENG)": o orçamento da obra fica no **ENG**. Quando o nome da obra bate com um empreendimento ENG, ele já vem marcado, com o aviso "Pelo nome da obra, o empreendimento parece ser … Confira antes de salvar."
- **"Desfazer a ligação"** tira o empreendimento; os itens de custo já gravados continuam na obra.
- "Só o administrador liga a obra ao Sienge." aparece para os demais perfis.
- "Sienge não configurado: defina SIENGE_SUBDOMAIN, SIENGE_API_USER e SIENGE_API_PASSWORD no servidor." indica que faltam as variáveis no servidor, com quem o administra. Para a Dreamis a frase é "Sienge da Dreamis não configurado: defina SIENGE_DREAMIS_SUBDOMAIN, SIENGE_DREAMIS_API_USER e SIENGE_DREAMIS_API_PASSWORD no servidor."
- "Para ligar a obra ao Sienge, aplique a migração 0057_sienge_link.sql" indica banco sem a coluna da ligação.
- "Dreamis (Tauá)" apagado no seletor, com "A conta da Dreamis (Tauá) fica disponível depois da migração 0067_sienge_accounts.sql.", indica banco sem a coluna da conta: até lá toda obra é da ATR.

## Responsáveis pelo Diário de Obra (desde 20/12/2026)

Logo depois do empreendimento do Sienge, a seção **"Responsáveis pelo Diário de Obra"** marca quem recebe o lembrete por e-mail das **10h** e das **15h** dizendo se o diário do dia foi enviado ao Sienge. O botão de cada pessoa ("Responsável" / "Não é responsável") grava na hora; marca e desmarca quem tem a obra e não é Consulta, e só pode ser marcado quem pode enviar o diário. Obra sem ligação com o Sienge não tem lembrete. As regras estão na seção "Diário de Obra: responsáveis e lembrete por e-mail das 10h e das 15h".`,
  },
  {
    id: 'navegacao-geral',
    title: 'Navegação: lateral, abas, cabeçalho, ajuda, modo reunião e celular',
    summary:
      'Onde fica cada coisa: lateral com o Dashboard, os grupos 1 Prazo, 2 Custo, 3 Controles de obra e 4 SST e o Apoio, trilha, "Como usar", Claudia, modo reunião, celular.',
    keywords: [
      'onde fica',
      'menu',
      'lateral',
      'aba 4',
      'aba 1.3',
      '1.3',
      'grupos do menu',
      'prazo',
      'controles de obra',
      'sst',
      'numeração das abas',
      'quadro de restrições',
      'planejamento de vagão',
      'como funciona',
      'como usar',
      'tour',
      'botão de ajuda',
      'interrogação',
      'modo reunião',
      'zoom',
      'texto maior',
      'celular',
      'sem resposta do servidor',
      'atualizar',
      'versão',
    ],
    screen: 'geral',
    body: `## A lateral

No computador, a barra azul à esquerda é o menu. De cima para baixo:

- Os logos e **"Obra 360"**: voltam à lista de obras.
- **"Empreendimentos" → "Obras"**: a lista de obras.
- Dentro de uma obra, o **nome da obra**, o **0 Dashboard da obra** no topo e quatro grupos numerados (desde 12/11/2026; o Custo desde 19/12/2026): **"1 · Prazo"**, com **1.1 Cronograma de longo prazo**, **1.2 Cronograma de médio prazo**, **1.3 Cronograma de curto prazo** e **1.4 Quadro de Restrições**; **"2 · Custo"**, com **2.1 Controle de custos**; **"3 · Controles de obra"**, com **3.1 Terminalidade**, **3.2 Histograma de mão de obra**, **3.3 Controle de produtividade**, **3.4 Diário de Obra**, **3.5 Estoque** e **3.6 FVS** (link para o sistema à parte); e **"4 · SST"**, com **4.1 Vistoria de segurança** e **4.2 Checklist de equipamentos**. Abaixo, o grupo **"Apoio"**: **Modelo federado**, **Arquivos IFC**, **Dívidas**, **Integrações** e **Configurações da obra**. Só aparecem as abas e os itens liberados para você; os números não mudam.
- O **Planejamento de vagão** não está mais na lateral: abre pelo botão "Planejamento de vagão" dentro da aba 1.1, para quem tem o módulo Vagões.
- Números antigos (até 12/11/2026): 1 = 1.1; 2 = 1.4 (o quadro, antes "Lista de pendência") e o botão da 1.1 (o vagão); 3 = 1.2; 4 = 1.3; 5 = 3.1; 6 = 4.1; 7 = 3.2; 8 = 3.3; 9 = 4.2.
- Números de 12/11 a 18/12/2026, antes do grupo Custo: 2.1 a 2.6 = 3.1 a 3.6 (Terminalidade, Histograma, Produtividade, Diário de Obra, Estoque e FVS); 3.1 = 4.1 (Vistoria de segurança); 3.2 = 4.2 (Checklist de equipamentos). Hoje a 2.1 é o Controle de custos.
- **"Administração"** (só admin): **"Configurações"** e **"Agente de IA"**.
- Logo abaixo do menu, a **versão do sistema** ("Versão V1.3.1 · 01/12/2026", desde 01/12/2026): é a versão que está no ar. Se, depois de uma publicação anunciada, ela ainda mostra o número antigo, a publicação não subiu (recarregue a página antes de concluir isso). Para o administrador, clicar leva ao histórico em Configurações → "Versões do sistema".
- Embaixo, o cartão com suas iniciais, nome e papel e o botão **"Sair do sistema"**.

**"Recolher menu"**, no canto da lateral, deixa só os ícones; "Expandir menu" a traz de volta.

## O cabeçalho

A barra fixa no topo mostra a **trilha** "Obras › nome da obra › aba": "Obras" leva à lista; o nome da obra, à aba inicial dela. À direita:

- **Claudia** (ícone de brilho): a assistente de planejamento, nas telas da obra; para administradores, em toda tela, numa janela que não bloqueia a página (Ctrl+J / ⌘J). Responde perguntas sobre os três prazos e propõe edições que só são gravadas quando você clica em "Aplicar". Veja a seção da assistente.
- **"Modo reunião"** (ícone de apresentação): aumenta o texto do sistema inteiro um degrau, para o projetor da sala. Fica aceso quando ligado, vale em todas as telas e a escolha fica neste navegador.
- **"Como usar"** ("?"): o tour da tela, descrito abaixo.

Cada aba abre com o mesmo cabeçalho: o número da aba num quadrado, "Aba N · código · nome da obra" (por exemplo, "Aba 1.3"), o título, uma linha do que a aba responde e o **"Como funciona"** (interrogação pequena), que abre a explicação longa da tela. Fecha com Esc ou clicando fora. Painéis dentro das telas podem ter o próprio "Como funciona".

## O tour "Como usar"

Escurece a tela e destaca, um por vez, cada botão e campo visível, com um cartão que diz o que ele faz. Use **"Próximo"**, **"Voltar"**, **"Concluir"** no fim, ou **"Sair do tour"** (ou Esc). O cartão conta "Passo X de N". **Nada é alterado durante o tour.** Ele mostra só o que existe na sua tela: botões que seu papel não tem e seções fechadas ficam de fora. Mudar de tela encerra o tour; o botão some em telas sem tour.

## No celular

A lateral desaparece. O botão de menu (três traços) abre a mesma lateral numa gaveta, com abas, Apoio, perfil e "Sair do sistema"; navegar fecha a gaveta. Dentro de uma obra, uma **faixa de abas** sob o cabeçalho traz o número e o nome curto de cada aba liberada ("1.3 Curto prazo") e rola de lado. A trilha mostra só a página atual.

## Atualização dos dados e aviso de conexão

Os dados se atualizam sozinhos: a cada 5 minutos com a aba visível, ao voltar à aba depois de meio minuto fora e depois de cada gravação sua, o sistema confere se alguém gravou algo e, só então, baixa os dados de novo. Numa reunião, duas pessoas veem o mesmo sem apertar F5.

Se uma recarga falhar, aparece uma faixa amarela sob o cabeçalho: **"Sem resposta do servidor. Mostrando os dados de há N min."** Os dados continuam válidos, mas podem estar desatualizados; **"Tentar de novo"** força a recarga, e a faixa some na próxima que der certo. Sessão expirada leva ao Portal Inteligência e, depois da entrada, de volta à mesma página.

Avisos de sucesso somem sozinhos; os de erro ficam até serem fechados. Nas confirmações (excluir, remover), Esc cancela.`,
  },
];
